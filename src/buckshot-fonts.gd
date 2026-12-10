extends SceneTree

# Keep the original fonts and add CJK glyphs before the original scene starts.
var _fonts: Array[FontFile] = []
var _cjk := FontFile.new()

func _initialize() -> void:
	JavaScriptBridge.eval('window.NAS_FONT_STATUS = "loading"')
	_cjk.data = FileAccess.get_file_as_bytes("/nas-cjk.otf")
	if not _cjk.has_char("中".unicode_at(0)):
		push_error("Chinese fallback font could not be loaded.")
		quit(1)
		return
	ThemeDB.fallback_font = _cjk
	var paths := [
		"fonts/AveriaSerif-Bold.ttf",
		"fonts/AveriaSerif-Regular.ttf",
		"fonts/DOTMATRI.TTF",
		"fonts/fonts language/GothicA1-Medium.ttf",
		"fonts/fonts language/NanumGothic-Regular.ttf",
		"fonts/fonts language/NotoSansKR-Medium.ttf",
		"fonts/fonts language/NotoSansKR-Regular.ttf",
		"fonts/OLDSSCH_.TTF",
		"fonts/fonts language/RobotoSlab-Medium_cyrillic.ttf",
		"fonts/fake receipt.otf",
		"fonts/fonts language/hydrogen copy.ttf",
		"main player/hydrogen.ttf",
		"fonts/steelfish rg.otf",
	]
	for path in paths:
		var font := load("res://" + path) as FontFile
		if font:
			font.fallbacks = font.fallbacks + [_cjk]
			_fonts.append(font)
	print("NAS CJK font ready: ", _fonts.size(), " fonts")
	JavaScriptBridge.eval('window.NAS_FONT_STATUS = "ready: %d"' % _fonts.size())
	_start_game.call_deferred()

func _start_game() -> void:
	change_scene_to_file(ProjectSettings.get_setting("application/run/main_scene"))
