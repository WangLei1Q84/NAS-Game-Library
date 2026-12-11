# 游匣 · NAS Game Library 2.0

基于 Balatro-Web-Saves，增加 8 款游戏的封面首页、搜索、游戏选择和独立服务器存档。后端没有 npm 依赖，浏览器在本机运行游戏，NAS 提供资源与持久化存档。

用于个人学习研究和自托管部署实践。游戏版权归各自权利人，学习用途不等于获得分发授权。请先阅读 [游戏版权免责声明](DISCLAIMER.md) 与 [来源说明](NOTICE.md)。

## 一键部署

只需 Docker 与 Docker Compose v2：

```sh
git clone https://github.com/WangLei1Q84/NAS-Game-Library.git
cd NAS-Game-Library
docker compose up -d --build
```

本机打开 <http://localhost:8088/>。其他设备通过服务器的 HTTPS 地址访问，可使用全部游戏。默认端口 **8088**，默认存档使用 Docker 命名卷，重建容器继续保留。

游戏基础资源放在本仓库 [v2.0.0 Release](https://github.com/WangLei1Q84/NAS-Game-Library/releases/tag/v2.0.0)，修复资源放在 [v2.0.1 Release](https://github.com/WangLei1Q84/NAS-Game-Library/releases/tag/v2.0.1)。构建时按 `resources.lock.json` 自动下载并校验；不依赖项目外的文件或既有私有镜像。首次构建需联网下载约 3 GB 资源。已有完整资源的本地副本直接使用现有文件。详细部署、NAS 目录挂载和离线使用见 [DEPLOYMENT.md](DEPLOYMENT.md)。

2.0.1 补齐《黎明前20分钟》的中文字形、升级图标和本地化引用，调整说明字号与升级名称文本框，并隔离旧浏览器缓存。未解锁的角色、武器仍正常显示锁头；原作标志与作者署名保留。部分上游没有详细翻译的升级沿用中文通用说明。

泰拉瑞亚回补上游的沙漠化阶段线程等待修复，并让服务器存档请求始终直接访问本站，避免被游戏网络代理接管。新建世界时保持页面打开，生成耗时取决于浏览器和设备。

## 游戏与存档

| 游戏 | 浏览器移植 | 同步内容 |
| --- | --- | --- |
| 小丑牌 Balatro | 原项目 / Fengari | Lua 存档、解锁、设置 |
| 四叶草深渊 CloverPit | Unity WebGL | PlayerPrefs、IDBFS 存档 |
| 黎明前20分钟 | Unity WebGL | 解锁、升级、设置；战斗中续玩以游戏自身支持为准 |
| 恶魔轮盘 | Godot Web | 用户目录与设置 |
| 植物大战僵尸 | Emscripten | `/saves` 玩家资料与关卡进度 |
| 空洞骑士 | Unity WebGL | 游戏触发保存后的存档与设置 |
| 蔚蓝 Celeste | MercuryWorkshop / FNA | OPFS `Celeste/Saves/` |
| 泰拉瑞亚 Terraria | MercuryWorkshop / FNA | OPFS `tsaves/`、`Terraria/` 中的角色、世界与设置 |

**蔚蓝 1.4.0.0 和泰拉瑞亚 1.4.4.9 已接入原版资源。** 首次进入时自动从 NAS 下载并准备资源，页面显示进度；更换设备、清理浏览器数据或新建存档后会再次准备。资源保存在当前设备、当前游戏存档的浏览器空间中，服务器只同步实际存档。这两款必须使用 HTTPS（或本机 localhost），并使用支持 OPFS、WebAssembly 线程的新版 Chrome / Edge。蔚蓝首次启动还会使用移植版自带的补丁流程生成浏览器可用程序集。

其他游戏的浏览器资源已经包含在 `games/` 与 `assets/`，约 1.7 GB；两款 FNA 游戏的原版资源包另占空间。首次进入大游戏需要下载较多内容。移动设备的键鼠操作、内存与 WebGL 支持取决于具体游戏；首页适配手机，不额外模拟触屏手柄。

## 启动与升级

```sh
docker compose up -d --build
```

默认端口 **8088**，访问 `http://NAS地址:8088/`。复制 `.env.example` 为 `.env` 后通过 `WEB_PORT` 更换端口。镜像名 `nas-game-library:2.0.1`，容器内部端口 3000。

Compose 保留原服务名 `balatro` 与卷名 `save-data`。从旧版升级时，在原部署目录运行，保留原 Compose 项目名、`.env` 和存档挂载。使用目录挂载的部署继续使用原路径：

```sh
docker compose -f docker-compose.yml -f docker-compose.bind.yml up -d --build
```

目录挂载通过 `SAVE_PATH`、`PUID`、`PGID` 设置，确保对应用户拥有目录写入权限。也可使用独立 NAS 配置：`docker compose -f docker-compose.nas.yml up -d --build`。升级时沿用原部署目录和存档挂载。不要运行 `docker compose down -v`，它会删除命名数据卷。

如果已有打包镜像：

```sh
docker load -i nas-game-library-2.0.1-image.tar
docker compose up -d --no-build
```

容器以普通用户运行，根文件系统只读，持久化目录 `/data/saves`，健康检查 `/healthz`。

## HTTPS

蔚蓝、泰拉瑞亚需要安全上下文。群晖反向代理可设置 HTTPS 域名 → `http://127.0.0.1:8088`，使用浏览器信任的证书，并保留后端头：

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

直接访问局域网 HTTP IP 时，页面会说明这两款游戏的 HTTPS 要求。其他游戏在下载缓存不可用时直接加载资源。整个服务需部署在域名根路径。服务面向可信家庭网络，未添加公网账户认证。

## 存档

点击封面，选择已有存档，或输入名称创建。每款游戏可以创建多个独立存档，供不同玩家或不同周目使用。

进入前先恢复服务器存档，再启动游戏。存储变化后延迟约 1.5 秒同步；每 15 秒检查线程和文件系统的变化。工具栏「同步」或「返回游戏库」会先尝试刷新并上传游戏已经保存的数据。服务同步实际存档，不保存游戏内存；请先触发游戏自身的保存点，并等待「已同步到服务器」。强制关闭浏览器不能保证最后几秒已上传。

同一浏览器禁止同时打开同一存档；不同设备同时修改时通过版本号检测冲突。网络错误时保留本机副本，恢复连接后重试。冲突时可以另存本机进度、导出备份，或明确选择服务器版本。二进制数据支持 IndexedDB 字节数组、时间戳和 OPFS 存档文件。FNA 加载器的 Steam 选项、凭据和安装资源不进入服务器存档。

首页「服务器存档」提供选择、改名、导入、导出与删除。导入会创建新存档；正在使用的存档需返回首页后才能改名或删除。

旧版小丑牌服务器存档原地兼容，无需搬迁。旧浏览器尚未上传的进度可点击「迁移本浏览器旧版进度」。原独立入口 `/web/index.html` 继续兼容，共用小丑牌服务器存档。

```text
/data/saves/
  <UUID>.json                  小丑牌原有存档，保持原路径
  .history/<UUID>/            最近 10 个旧版本
  .trash/                     已删除存档备份
  games/
    cloverpit/<UUID>.json
    20-minutes/<UUID>.json
    buckshot-roulette/<UUID>.json
    pvz/<UUID>.json
    hollow-knight/<UUID>.json
    celeste/<UUID>.json
    terraria/<UUID>.json
```

每个游戏目录也有独立 `.history/` 与 `.trash/`。小丑牌单次 JSON 请求上限 8 MiB，其他游戏为 128 MiB，包含 base64 编码后的内容。服务器原子写入并保留旧版本；备份时复制整个存档目录。

```sh
docker compose cp balatro:/data/saves ./saves-backup
```

## 本地运行与资源更新

恶魔轮盘需要通过现有 HTTPS 地址或本机 localhost 打开，局域网 HTTP IP 会提前显示提示。游戏内 `Options → Language → 简体中文（SIMPLIFIED）` 可切换中文，退出选项后会随当前服务器存档保存。启动时加载 Noto CJK 后备字体以修复中文方框。

蔚蓝标题画面用键盘 `C` 继续；先点击游戏画面使其获得焦点，再用方向键选择菜单。首次资源准备完成后点击 `Patch Celeste`，Everest 开关保持关闭即可游玩原版。

空洞骑士原生支持改键：主菜单 `Options → Keyboard`，游戏内也可从暂停菜单进入选项。播放器「操作说明」列出默认按键。使用键盘前先点击游戏画面；改键后退出菜单并等待服务器同步。

```sh
npm start
# http://localhost:3000/
```

需要 Node.js 22+。`HOST`、`PORT`、`SAVES_DIR` 可覆盖运行参数；默认存档在项目 `saves/`。资源脚本需要 Python 3.12+、联网；解包 Celeste 的 zstd 发布包还需 Node.js 24+。已下载资源可直接构建，不必再次联网安装。

从 Git 克隆后在宿主机直接运行 Node 服务时，先执行 `npm run prepare-resources` 下载已打包资源。Docker 部署会自动完成此步骤。

```sh
python scripts/install-games.py
python scripts/install-games.py --game cloverpit
```

脚本记录固定提交或发布版本至 `games/<游戏>/installed.json`，重复运行会复用已有文件并应用适配。升级某个游戏时，先备份资源和服务器存档，再移走对应游戏目录重新运行；不要在游玩时更新。封面来自原游戏 Steam 商店。

FNA 原版资源包已位于 `games/celeste/resources.tar.gz` 与 `games/terraria/resources.tar.gz`，无需重新解包原始安装文件。资源打包只包含 `Content/` 和蔚蓝的 FNA `Celeste.exe`，不包含个人存档；泰拉瑞亚使用已安装的 1.4.4.9 浏览器引擎。如需更换自己取得的原版文件，可将解压文件放到本项目 `.local/` 后重建资源包：

```sh
python scripts/package-fna-resources.py celeste .local/celeste
python scripts/package-fna-resources.py terraria .local/terraria
```

输出为 `games/<游戏>/resources.tar.gz` 与 `resources.json`，随现有镜像部署。未提供资源包时保留上游的手动导入页面。首次安装按流式解压写入，安装完成才标记就绪，中断后刷新可重试；安装过程不会写入游戏存档目录。

```sh
npm test
```

后端检查覆盖旧存档兼容、游戏隔离、磁盘持久化、并发冲突、世界存档大小、备份与静态资源边界。浏览器存档桥位于 `src/storage-shim.js`、`src/game-bridge.js`，包括线程隔离和启动前恢复。首页、播放器位于 `web/library.*`、`web/player.*`。上游来源见 [NOTICE.md](NOTICE.md)。

## 项目打包

Git 仓库保存部署代码、文档和 `resources.lock.json`；游戏大文件由同一仓库的 Release 承载，避免 Git 单文件限制。下载器校验资源包和展开后的文件，Docker 构建会把它们全部复制进镜像。仓库不包含个人存档、NAS 历史配置、账户凭据或本地下载缓存。

完整本地项目可打包为可迁移的部署目录：

```sh
python scripts/package-release.py dist/nas-game-library-complete.tar.gz
```

生成 Release 资源和校验清单：

```sh
python scripts/package-release.py dist --github-assets --repository WangLei1Q84/NAS-Game-Library --tag v2.0.1
```

修改资源后应使用新的 Release 标签并提交新的 `resources.lock.json`。原始安装包和 `.local/` 不是部署必需文件。

《黎明前20分钟》资源修复的维护方法见 [scripts/20minutes-maintenance.md](scripts/20minutes-maintenance.md)。普通 Docker 部署直接使用修复包，无需安装这些维护依赖。
