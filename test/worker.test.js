import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { Miniflare, Response } from "miniflare";
import config from "../wrangler.json" with { type: "json" };

const origin = "https://aur.anlor.top";

function upstream(request) {
    const url = new URL(request.url);
    if (url.pathname === "/rpc/redirect") {
        return Response.redirect(url.searchParams.get("to"), 307);
    }
    if (url.pathname.endsWith("/git-upload-pack")) {
        return new Response(request.body, {
            headers: {
                "Content-Type": "application/x-git-upload-pack-result",
                "X-Protocol": request.headers.get("Git-Protocol"),
                "X-Request-Type": request.headers.get("Content-Type"),
            },
        });
    }
    const range = request.headers.get("Range");
    return Response.json({
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
    }, {
        status: range ? 206 : 200,
        headers: { "Set-Cookie": "session=private", ...(range && { "Content-Range": "bytes 0-5/42" }) },
    });
}

const proxy = {
    config: {
        name: config.name,
        compatibilityDate: config.compatibility_date,
        manifest: {
            mainModule: config.main,
            modules: {
                [config.main]: { type: "esm", contents: readFileSync(config.main, "utf8") },
            },
        },
    },
    dev: { outboundService: { type: "fetcher", handler: upstream } },
};
const worker = new Miniflare({ workers: [proxy], cf: false });
after(() => worker.dispose());

for (const path of [
    "/rpc?v=5&type=info&arg[]=yay&arg[]=pikaur",
    "/rpc/?v=5&type=search&arg=lib%2B%2B",
    "/rpc/v5/info?arg%5B%5D=yay",
    "/cgit/aur.git/plain/PKGBUILD?h=yay",
    "/cgit/aur.git/snapshot/yay.tar.gz",
    "/packages.gz",
    "/libc++.git/info/refs?service=git-upload-pack",
]) {
    test(`forwards ${path} intact to AUR`, async () => {
        const response = await worker.dispatchFetch(origin + path);
        assert.equal(response.status, 200);
        const { url, method } = await response.json();
        assert.equal(url, "https://aur.archlinux.org" + path);
        assert.equal(method, "GET");
    });
}

test("forwards range metadata and isolates cookies and credentials", async () => {
    const response = await worker.dispatchFetch(origin + "/packages.gz", {
        headers: { Cookie: "id=secret", Authorization: "Bearer secret", Range: "bytes=0-5" },
    });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Range"), "bytes 0-5/42");
    assert.equal(response.headers.get("Set-Cookie"), null);
    const { headers } = await response.json();
    assert.equal(headers.range, "bytes=0-5");
    assert.equal(headers.cookie, undefined);
    assert.equal(headers.authorization, undefined);
});

test("streams binary Git negotiation and preserves protocol headers", async () => {
    const body = new Uint8Array([0, 255, 128, 10]);
    const response = await worker.dispatchFetch(origin + "/yay.git/git-upload-pack", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-git-upload-pack-request",
            "Git-Protocol": "version=2",
        },
        body,
    });
    assert.equal(response.headers.get("X-Protocol"), "version=2");
    assert.equal(response.headers.get("X-Request-Type"), "application/x-git-upload-pack-request");
    assert.equal(response.headers.get("Content-Type"), "application/x-git-upload-pack-result");
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), body);
});

for (const [method, path] of [
    ["GET", "/packages/yay?O=10&K=lib%2B%2B"],
    ["HEAD", "/pkgbase/yay"],
    ["GET", "/"],
]) {
    test(`redirects ${method} ${path} to the AUR website`, async () => {
        const response = await worker.dispatchFetch(origin + path, { method, redirect: "manual" });
        assert.equal(response.status, 302);
        assert.equal(response.headers.get("Location"), "https://aur.archlinux.org" + path);
    });
}

for (const [method, path, status] of [
    ["POST", "/yay.git/git-receive-pack", 404],
    ["GET", "//example.net/rpc", 404],
    ["POST", "/cgit/aur.git/plain/PKGBUILD?h=yay", 405],
]) {
    test(`rejects ${method} ${path}`, async () => {
        const response = await worker.dispatchFetch(origin + path, { method });
        assert.equal(response.status, status);
    });
}

for (const [target, status, location] of [
    ["https://aur.archlinux.org/rpc/?v=5", 307, origin + "/rpc/?v=5"],
    ["https://example.net/", 502, null],
]) {
    test(`handles redirects to ${target}`, async () => {
        const response = await worker.dispatchFetch(origin + "/rpc/redirect?to=" + encodeURIComponent(target), {
            redirect: "manual",
        });
        assert.equal(response.status, status);
        assert.equal(response.headers.get("Location"), location);
    });
}
