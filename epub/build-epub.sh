#!/bin/bash

# 密碼戰爭 EPUB 生成腳本
# 使用方法: ./epub/build-epub.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
SRC_DIR="$PROJECT_ROOT/src"
EPUB_DIR="$PROJECT_ROOT/epub"
OUTPUT_FILE="$EPUB_DIR/密碼戰爭.epub"

echo "開始生成 EPUB..."

# 創建臨時目錄用於預處理文件
TEMP_DIR=$(mktemp -d)
trap "rm -rf $TEMP_DIR" EXIT

# 預處理函數：根據文件名調整標題層級
# 主章節 (如 3-xxx.md) 保持 #
# 子章節 (如 3.1-xxx.md) 的 # 改為 ##
preprocess_file() {
    local src_file="$1"
    local filename=$(basename "$src_file")
    local dest_file="$TEMP_DIR/$filename"

    # 檢查是否為子章節（文件名包含小數點，如 3.1-xxx.md）
    if [[ "$filename" =~ ^[0-9]+\.[0-9]+-.*\.md$ ]]; then
        # 子章節：將第一行的 # 標題改為 ##
        awk 'NR==1 && /^# / {sub(/^# /, "## ")} {print}' "$src_file" > "$dest_file"
    else
        # 主章節或其他文件：保持原樣
        cp "$src_file" "$dest_file"
    fi

    echo "$dest_file"
}

# 按照 SUMMARY.md 的順序排列章節文件
CHAPTERS=(
    "0-book-info.md"
    "0-preface.md"
    "0-prologue.md"
    "1-crypto-wars.md"
    "2-communication-revolution.md"
    "2.1-written-words.md"
    "2.2-printing-press.md"
    "2.3-postal-system.md"
    "2.4-telegraph.md"
    "2.5-telephone.md"
    "2.6-summary.md"
    "3-cycherpunk.md"
    "3.1-ap.md"
    "3.2-arise.md"
    "3.3-fear-of-big-brother.md"
    "3.4-cyberpunk-objectives.md"
    "3.5-code-is-law.md"
    "3.6-crypto-singularity.md"
    "3.7-cypherpunk-anarchist.md"
    "3.8-hacker-ethic.md"
    "3.9-cypherpunk-and-counterculture.md"
    "3.10-cypherpunk-distrust.md"
    "3.11-cypherpunk-literature-and-film.md"
    "4-cw1-des.md"
    "4.1-codebreakers.md"
    "4.2-horst-feistel.md"
    "4.3-demon-rechristened.md"
    "4.4-seeking-data-encryption-standard.md"
    "4.5-public-criitique.md"
    "4.6-workshop.md"
    "4.7-senate-investigation.md"
    "4.8-90s-cypherpunks-and-des.md"
    "4.9-DES-retrospect.md"
    "4.10-quarter-century-protest.md"
    "5-cw1-academic.md"
    "5.1-diffie-hellman.md"
    "5.2-diffie-crypto.md"
    "5.3-hellman-crypto.md"
    "5.4-public-key-cryptography.md"
    "5.5-new-directions.md"
    "5.6-rsa.md"
    "5.7-testing-rsa.md"
    "5.8-nsa-warns.md"
    "5.9-itar-ear.md"
    "5.10-nsf.md"
    "5.11-new-nsa-director.md"
    "5.12-nsa-classifies.md"
    "5.13-nsa-academia.md"
    "5.14-public-crypto-study-group.md"
    "5.15-adleman-funding.md"
    "5.16-voluntary-review-loses.md"
    "5.17-cw1-summary.md"
    "5.18-digital-privacy-activists.md"
    "6-cw2-dss-keyescrow.md"
    "6.1-digital-signature-standard.md"
    "6.2-key-escrow.md"
    "6.3-key-escrow-public-response.md"
    "6.4-son-of-clipper.md"
    "6.5-crypto-in-information-society.md"
    "6.6-key-escrow-clipper-iii.md"
    "7-cw2-export.md"
    "7.1-1991-CCTA.md"
    "7.2-phil-zimmermann.md"
    "7.3-pgp-2.md"
    "7.4-zimmermann-investigation.md"
    "7.5-publicity.md"
    "7.6-patent-mit.md"
    "7.7-circumvent-export-controls.md"
    "7.8-zimmermann-investigation-conclusion.md"
    "7.9-bernstein.md"
    "7.10-applied-cryptography.md"
    "7.11-junger.md"
    "7.12-enc-congress.md"
    "7.13-subvert-foreign-governments.md"
    "7.14-towers-fall.md"
    "7.15-cw2-summary.md"
    "8-cw3.md"
    "8.1-snowden.md"
    "8.2-bullrun.md"
    "8.3-snowden-impact.md"
    "8.4-lavabit.md"
    "8.5-fbi-encryption.md"
    "8.6-apple-bernardino.md"
    "8.7-burr-feinstein.md"
    "8.8-uk.md"
    "8.9-trump-years.md"
    "8.10-biden-victory.md"
    "8.11-cw3-summary.md"
    "9-conclusion.md"
    "9.1-debate-forward.md"
    "9.2-future.md"
)

# 構建輸入文件列表（使用預處理後的文件）
INPUT_FILES=""
for chapter in "${CHAPTERS[@]}"; do
    if [ -f "$SRC_DIR/$chapter" ]; then
        processed_file=$(preprocess_file "$SRC_DIR/$chapter")
        INPUT_FILES="$INPUT_FILES $processed_file"
    else
        echo "警告: 找不到文件 $chapter"
    fi
done

# 檢查封面圖片
COVER_OPTION=""
if [ -f "$EPUB_DIR/cover.png" ]; then
    COVER_OPTION="--epub-cover-image=$EPUB_DIR/cover.png"
    echo "使用封面圖片: $EPUB_DIR/cover.png"
else
    echo "提示: 未找到封面圖片 ($EPUB_DIR/cover.png)，將生成無封面的 EPUB"
fi

# 執行 Pandoc
pandoc \
    --from markdown \
    --to epub3 \
    --output "$OUTPUT_FILE" \
    --metadata-file="$EPUB_DIR/metadata.yaml" \
    --css="$EPUB_DIR/epub.css" \
    --toc \
    --toc-depth=2 \
    --split-level=1 \
    $COVER_OPTION \
    $INPUT_FILES

echo "EPUB 生成完成: $OUTPUT_FILE"
echo ""
echo "後續步驟:"
echo "1. 下載封面圖片並保存為 epub/cover.jpg"
echo "2. 用 Calibre 打開 EPUB 進行最終檢查和元數據完善"
echo "3. 如需修改樣式，編輯 epub/epub.css 後重新生成"
