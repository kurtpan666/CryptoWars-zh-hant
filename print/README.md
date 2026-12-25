# 紙質書內文排版

由 `src/` 的 Markdown 譯稿直接生成內文 PDF。譯稿修改後重新執行即可，不必在排版檔中改字。

```
cd print
npm install
npm run sample    # 全書試排，並抽出樣張
npm run book      # 全書
```

可加的參數：`-- --layout vertical` 改用直排，`-- --marks` 加裁切線與出血。`-- --src 路徑` 改用另一份譯稿目錄試排。成品在 `print/out/`。若已裝有 Chromium，可用環境變數 `CHROMIUM_PATH` 指定，否則由 Vivliostyle 自行下載。

開本、字號、行距、每行字數、每頁行數、邊距、版權頁文字、樣張所抽篇目都在 `book.config.json`。版心由字號乘字數、行距乘行數得出，切口與地腳是餘數，邊距過小時程式會報錯。標題、引文等樣式在 `book.css`。

章節順序取自 `src/SUMMARY.md`，標題取自各檔首行。網頁專用的內容（章首導覽清單、超連結、網上封面圖）不進紙本。中西文之間的手打空格會被刪去，由排版引擎統一加間距；書名號內的星號不另加樣式，其餘中文強調用著重號，西文用斜體。除此以外不更動譯文。

字體均為 OFL 授權，可作商業印刷：思源宋體香港版（Noto Serif HK）、思源黑體香港版（Noto Sans HK）、芫荽（Iansui）、Source Serif 4。內文黑色為 CMYK 單黑（K100）。
