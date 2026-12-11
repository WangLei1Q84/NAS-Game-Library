# 来源与版权

本项目基于 [ns2250225/Balatro](https://github.com/ns2250225/Balatro) 的网页移植，包含命名存档服务及存档窗口恢复修复。

- 原作《Balatro》的游戏代码、美术与音频版权归 LocalThunk / Playstack 所有。
- 原网页移植由 atb-game-porting 技能完成，由 [fun.aitobox.com](https://fun.aitobox.com) 提供支持。
- Lua 虚拟机使用 [Fengari](https://fengari.io/)（MIT 协议），项目保留了上游提供的浏览器运行时。

游戏代码和资源的使用与分发仍适用原权利方的授权条件。

## 新增浏览器移植

本项目接入现有浏览器移植构建，新增封面入口、同源资源托管与服务器存档适配。固定版本信息记录于各游戏目录的 `installed.json`。

| 游戏 | 浏览器移植来源 |
| --- | --- |
| CloverPit | https://github.com/web-ports/clover-pit |
| 20 Minutes Till Dawn | https://github.com/web-ports/20-minutes |
| Buckshot Roulette | https://github.com/genizy/web-port/tree/main/buckshot-roulette |
| Plants vs. Zombies | https://github.com/web-ports/pvz |
| Hollow Knight | https://github.com/web-ports/hollow-knight |
| Celeste | https://github.com/MercuryWorkshop/celeste-wasm |
| Terraria | https://github.com/MercuryWorkshop/terraria-wasm |

游戏名称、美术、音乐、逻辑与 Steam 封面归各自原作者及发行商所有。Unity、Godot、Emscripten、.NET、FNA 等运行时及附带库适用各自许可；保留上游构建携带的许可文件。Celeste、Terraria 浏览器加载器与对应的原版资源单独打包。资源放置于 Release 不改变其版权归属，也不表示取得了公开分发授权。完整说明见 [DISCLAIMER.md](DISCLAIMER.md)。

本地托管适配包括移除 CDN base、调整资源路径、移除 Celeste 外部统计脚本、停用 Terraria 原站根作用域 Service Worker、导出 Unity 文件系统供存档同步使用。保留游戏与运行时的作者署名。

恶魔轮盘的中文后备字体使用 [Noto Sans CJK SC Regular](https://github.com/notofonts/noto-cjk/tree/main/Sans/OTF/SimplifiedChinese)，遵循 SIL Open Font License 1.1；完整许可位于 `assets/fonts/NotoSansCJK-LICENSE.txt`。启动适配为原字体补充缺失字形，保留原游戏翻译和语言设置。

《黎明前20分钟》修复使用移植包内原有的 Noto Sans SC 字体重建中文字形图集，优先使用中文字库，恢复升级图标与翻译键引用，并补充少量中文提示。游戏内容与字体的版权归属不变。

泰拉瑞亚的沙漠化阶段修复回补自 MercuryWorkshop/terraria-wasm 的提交 [ad8c65e](https://github.com/MercuryWorkshop/terraria-wasm/commit/ad8c65eacdae58c44efb66a99d2985c78fbc5dcc)（fix desertification）。
