# cfaur

部署在 Cloudflare Workers 上的 AUR 只读反向代理。将 AUR helper 的地址设为 `https://aur.anlor.top`，末尾不加斜杠。

## 配置 AUR helper

### yay

同时保存 AUR 和 RPC 地址，避免已有的 [`aurrpcurl` 配置](https://github.com/Jguer/yay/blob/next/pkg/settings/args.go) 让更新查询继续走原站。

```sh
yay --aururl https://aur.anlor.top --aurrpcurl 'https://aur.anlor.top/rpc?' --save
```

用 `yay -Qua` 检查 AUR 更新，或用 `yay -Gp yay` 查看 PKGBUILD。

### pikaur

在 `~/.config/pikaur.conf` 的 [`[network]` 节](https://github.com/actionless/pikaur/blob/master/pikaur/config.py) 中设置以下选项。

```ini
[network]
AurUrl = https://aur.anlor.top
```

用 `pikaur -Qua` 检查 AUR 更新，或在空目录中执行 `pikaur -G yay` 下载构建文件。

### 已有的 Git 仓库

如果之前克隆的仓库仍访问原站，先在仓库内执行 `git remote get-url origin`。可以只修改该仓库的远端地址，例如在 yay 的仓库中执行以下命令。

```sh
git remote set-url origin https://aur.anlor.top/yay.git
```

也可以为当前用户的所有 Git 仓库启用 URL 重写。以下设置会影响所有以 `https://aur.archlinux.org/` 开头的 Git 请求。

```sh
git config --global --add url."https://aur.anlor.top/".insteadOf https://aur.archlinux.org/
```

## 代理范围

Worker 只访问 `https://aur.archlinux.org`，支持 RPC、包列表、cgit 原始文件和快照，以及 Git Smart HTTP 的克隆和拉取。Worker 不转发 Cookie 和认证信息，不额外缓存上游内容。PKGBUILD 中指向其他站点的源码仍由 makepkg 直接下载。

点击 yay 等工具显示的包链接时，浏览器会跳转到 AUR 原站。对于根路径、包详情页等代理范围外的路径，Worker 对 GET 和 HEAD 请求返回 302，保留路径和查询参数。网页需要浏览器能直接访问原站。

可用以下命令检查查询、文件下载和 Git 传输。

```sh
curl -fsS 'https://aur.anlor.top/rpc?v=5&type=info&arg%5B%5D=yay'
curl -fsS 'https://aur.anlor.top/cgit/aur.git/plain/PKGBUILD?h=yay'
git clone https://aur.anlor.top/yay.git
git -C yay fetch origin
```

## 开发与部署

使用 Node.js 26 和 pnpm 12。运行 `pnpm install --frozen-lockfile` 安装依赖，`pnpm test` 在 Miniflare 中测试，`pnpm dev` 启动本地 Worker。

[自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) 在 [wrangler.json](wrangler.json) 中配置。登录托管 `anlor.top` 的 Cloudflare 账号后部署，Cloudflare 会管理 DNS 记录和 HTTPS 证书。

```sh
pnpm exec wrangler login
pnpm run deploy
```
