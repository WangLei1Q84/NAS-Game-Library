# Docker 部署

项目名：游匣 · NAS Game Library。默认监听宿主机 8088 端口，容器内部为 3000。项目不依赖某台 NAS 的路径、旧镜像或账号。

## 直接部署

安装 Docker Engine 与 Docker Compose v2 后：

```sh
git clone https://github.com/WangLei1Q84/NAS-Game-Library.git
cd NAS-Game-Library
docker compose up -d --build
```

本机访问 `http://localhost:8088/`。其他设备访问 `http://服务器地址:8088/`。蔚蓝、泰拉瑞亚、恶魔轮盘需使用 HTTPS 或本机 localhost；反向代理配置见 README。

从 Git 克隆时，Docker 构建阶段会根据 `resources.lock.json` 下载 v2.0.0 的三份基础资源，以及 v2.0.1 的 `gameplay-fixes.tar.gz`，依次解包并校验 SHA-256。无需在宿主机安装 Node、Python 或手动寻找原版文件。首次构建需要能访问 Docker Hub、GitHub 及其 Release 下载服务，并预留约 15 GB 磁盘空间。完整本地项目已有 `assets/`、`games/`、`web/covers/` 时，直接校验并使用本地文件。

## 存档持久化

默认 Compose 使用 Docker 命名卷 `save-data`，容器路径 `/data/saves`。重复构建与替换容器继续使用同一个卷。升级时保留 Compose 项目名和卷，不要运行 `docker compose down -v`。

NAS 需要把存档放在项目旁边时，可使用目录挂载：

```sh
cp .env.example .env
mkdir -p saves
# 将 .env 的 PUID、PGID 设置为拥有 saves 目录写入权限的用户和组。
docker compose -f docker-compose.nas.yml up -d --build
```

NAS 配置的构建上下文就是当前项目目录；也可用通用的 `docker-compose.yml` 加 `docker-compose.bind.yml`。已有服务升级时，继续配置原来的 `SAVE_PATH`、用户和端口。

## 检查、日志与备份

```sh
docker compose ps
docker compose logs --tail 100
docker compose exec balatro bun -e "fetch('http://127.0.0.1:3000/healthz').then(async r=>console.log(r.status,await r.text()))"
docker compose cp balatro:/data/saves ./saves-backup
```

目录挂载配置部署时，将上述命令改为 `docker compose -f docker-compose.nas.yml ...`。备份整个存档目录即可同时保留游戏进度、历史版本与回收备份。

## 资源离线准备

从 v2.0.0 Release 下载 `game-runtime.tar.gz`、`celeste-resources.tar.gz`、`terraria-resources.tar.gz`，再从 v2.0.1 下载 `gameplay-fixes.tar.gz` 与 `SHA256SUMS`。校验后按以下顺序整理：

```text
解压 game-runtime.tar.gz 到项目根目录
celeste-resources.tar.gz  → games/celeste/resources.tar.gz
terraria-resources.tar.gz → games/terraria/resources.tar.gz
最后解压 gameplay-fixes.tar.gz 到项目根目录，覆盖修复文件
```

此时 Docker 构建不再下载游戏资源；基础镜像 `oven/bun:1.3.14-slim` 仍需在 Docker 本地存在或可联网拉取。若需要完全离线运行，可在已完成构建的机器上使用 `docker save` 导出镜像，再到目标机器 `docker load` 后执行 `docker compose up -d --no-build`。

## 版权说明

本项目用于个人学习研究与自托管实践。游戏及第三方资源的版权属于各自权利人；学习用途不等于分发授权。使用与再次发布前请阅读 [DISCLAIMER.md](DISCLAIMER.md) 和 [NOTICE.md](NOTICE.md)。
