# 《黎明前20分钟》资源修复

普通部署直接使用 Release 修复包；此流程仅供重新生成资源时使用，不会修改存档。

输入版本固定为 web-ports/20-minutes 的提交 `e82366ecffd3ed46f804da050d02a44422986204`。将该提交中未经修改的 `Build/20minutes.data.part1` 与 `part2` 按顺序拼接为 `original-20minutes.data`。脚本检查输入 SHA-256，拒绝其他版本或已经修复的文件。

```sh
python -m pip install -r scripts/requirements-20minutes.txt
python scripts/patch-20minutes.py original-20minutes.data
```

脚本使用资源内原有的 Noto Sans SC 字体生成静态字形图集，调整字库顺序、字号和升级名称文本框，恢复 164 项升级的图标与本地化引用。少数缺少原图标的项目复用最接近的已有图标；无详细描述的项目使用中文通用说明，不改变升级效果。输出两个 data 分片，并更新 `src/20minutes-resources.json` 的版本与哈希。

之后重新打包 Release 并更新 `resources.lock.json`。字体修复包、加载器和清单必须一起发布；不要用原始资源覆盖修复分片。Docker 运行时不需要 Python、UnityPy、NumPy、SciPy 或 FreeType。
