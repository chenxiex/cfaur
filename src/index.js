const upstream = "https://aur.archlinux.org";
const forwardedHeaders = [
    "Accept", "Content-Type", "Content-Encoding", "Git-Protocol", "User-Agent",
    "If-Modified-Since", "If-None-Match", "If-Range", "Range",
];

function allowedMethods({ pathname, searchParams }) {
    if (pathname === "/rpc" || pathname.startsWith("/rpc/")) {
        return ["GET", "HEAD", "POST"];
    }
    if (/^\/[a-z0-9@_+.-]+\.git\/git-upload-pack$/.test(pathname)) {
        return ["POST"];
    }
    if (/^\/[a-z0-9@_+.-]+\.git\/info\/refs$/.test(pathname)
        && searchParams.get("service") === "git-upload-pack") {
        return ["GET", "HEAD"];
    }
    if (pathname.startsWith("/cgit/aur.git/plain/")
        || pathname.startsWith("/cgit/aur.git/snapshot/")
        || /^\/(packages|pkgbase|packages-meta-v1\.json|packages-meta-ext-v1\.json)\.gz$/.test(pathname)) {
        return ["GET", "HEAD"];
    }
    return [];
}

export default {
    async fetch(request) {
        const url = new URL(request.url);
        const target = upstream + url.pathname + url.search;
        const methods = allowedMethods(url);
        if (!methods.length) {
            if ((request.method === "GET" || request.method === "HEAD") && !url.pathname.startsWith("//")) {
                return Response.redirect(target, 302);
            }
            return new Response("Unknown AUR endpoint", { status: 404 });
        }
        if (!methods.includes(request.method)) {
            return new Response("Method not allowed", {
                status: 405,
                headers: { Allow: methods.join(", ") },
            });
        }

        const headers = new Headers();
        for (const name of forwardedHeaders) {
            const value = request.headers.get(name);
            if (value !== null) {
                headers.set(name, value);
            }
        }

        let response;
        try {
            response = await fetch(target, {
                method: request.method,
                headers,
                body: request.body,
                redirect: "manual",
                cache: "no-store",
            });
        } catch {
            return new Response("AUR upstream unavailable", { status: 502 });
        }

        const result = new Response(response.body, response);
        result.headers.delete("Set-Cookie");
        result.headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
        result.headers.set("X-Content-Type-Options", "nosniff");

        const location = result.headers.get("Location");
        if (location) {
            const redirect = URL.parse(location, target);
            if (!redirect || redirect.origin !== upstream) {
                return new Response("Invalid AUR redirect", { status: 502 });
            }
            result.headers.set("Location", url.origin + redirect.pathname + redirect.search + redirect.hash);
        }
        return result;
    },
};
