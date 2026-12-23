// 繁殖検診入力サイト 設定ファイル
// ※ このファイルは GitHub Pages で公開されます。検診データ・合言葉(キー)は絶対に書かないこと。

window.EXAM_CONFIG = {
  // ===== 保存先 =====
  // "github"（推奨）… 非公開データリポジトリを GitHub API で読み書き。下の GH_* を設定。
  // "gas"           … Google Apps Script（予備案）。API_URL を設定。
  // 空 ""           … GH_OWNER/GH_REPO があれば github、API_URL があれば gas、どちらも無ければデモモード
  //                   （同梱のダミーデータ・端末内保存のみ）。
  BACKEND: "",

  // GitHub（推奨）: 検診データを置く **Private** リポジトリ。アクセスキー（トークン）はここに書かない。
  //   リポジトリ名がここに見えても、Private なので中身は読めない（推測されにくい名前にしておく）。
  GH_OWNER: "goto-lig",
  GH_REPO: "smr-exam-data",   // Private（キーはここに書かない）
  GH_BRANCH: "main",
  GH_ROOT: "exams",

  // Google Apps Script（予備案）ウェブアプリの URL。例: "https://script.google.com/macros/s/XXXXXXXX/exec"
  API_URL: "",

  // 牛を選んだ後の入力画面の順番（1画面＝1項目）。
  //   preg=妊鑑 / ovary=卵巣所見(左右) / treat=処置 / memo=疾病・メモ
  // かい指定の流れ「卵巣所見 → 処置 → メモ」に、妊鑑を先頭に組み込んでいる（直検で最初に妊否を見るため）。
  STEPS: ["preg", "ovary", "treat", "memo"],

  // 妊鑑画面を出す牛: "ai" = AI/前回 に授精記録がある牛だけ（未授精の牛は飛ばす） / "all" = 全頭
  // 飛ばした牛でも、画面上部の「妊鑑」タブを押せば入力できる。
  PREG_FOR: "ai",

  // 卵巣所見の選択肢（左右共通）。既存ダッシュボード検診表の表記に合わせる。
  OVARY_OPTIONS: ["F", "CL", "Fc", "－"], // Fc=卵胞嚢腫。複数選択で組み合わせる（例 F・CL、Fc・CL）。「－」は排他（かい決定 2026-12-23）

  // 妊鑑の選択肢。
  PREG_OPTIONS: ["＋", "－"],

  // 一覧・個体画面で赤文字にする基準（かい決定 2026-12-22。後からここで変更できる）。
  // 分娩後日数は dimOver を超えたら赤。乳量・乳脂・MUN は範囲外で赤。
  // 乳量等の範囲は、和牛借腹候補の条件としてかいが示した範囲をまず使っている。
  ALERT_RANGES: {
    dimOver: 200,
    milk: [20, 50],   // kg
    fat: [3.8, 4.8],  // %
    mun: [7, 13],
  },

  // 処置の選択肢。ダッシュボード検診表で選択できるもの全て（かい決定 2026-12-22、
  // 同日ダッシュボード画面で全項目を確認済み）。
  // プログラムはどれか1つ、治療は併用できる（例：LH・PG）。未選択＝「なし」。
  // 文字列はそのまま検診結果・ダッシュボード検診表・Farmnote対応表（mapping/farmnote_mapping.json）のキーになる。
  TREATMENT_PROGRAM: ["SS", "SS1日後", "SS2日後", "SS3日後", "SS4日後", "シダー", "シダー9日", "LH", "OS", "DO"],
  TREATMENT_THERAPY: ["PG", "PG×2", "薬注"],
  // セットボタン（かい決定 2026-12-23）：PGは治療に含まれるため、LHと分けて押す代わりに
  // 「PG・LH」ボタンを置く。保存値は従来どおり PG と LH の2項目（ダッシュボードのセット扱いと同じ）。
  TREATMENT_SET: ["PG・LH"],

  // 旧形式（グループなし）の互換用。全処置項目の一覧。
  TREATMENT_OPTIONS: ["SS", "SS1日後", "SS2日後", "SS3日後", "SS4日後", "シダー", "シダー9日", "LH", "OS", "DO", "PG", "PG×2", "薬注"],

  // 疾病ボタン（Farmnote に「疾病障害」として別登録するもの。mapping/farmnote_mapping.json と同じ名前にする）
  DISEASE_OPTIONS: ["子宮内膜炎", "子宮蓄膿症", "肢痛"],

  // メモのワンタップ定型文（押すとメモ欄に追記。もう一度押すと取り消し）。
  // 繁殖中止・様子見・胚死滅・ET予定 は Farmnote では繁殖検診メモへの転記のみ（手順書どおり）。
  MEMO_PRESETS: ["発情", "様子見", "繁殖中止", "胚死滅", "ET予定"],
};
