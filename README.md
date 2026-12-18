# ネオブルータリズム図解の作り方

太い枠線、ぼかしのない影、明るい配色の図解を、素の HTML と CSS で作る方法を解説するサイトです。
https://osakanalabel.github.io/neobrutalismcss-sample/

- 図解部品だけを使う場合は、`assets/nbz-diagram.css` を持ち出してください
- 手元で読む場合は、`index.html` をブラウザーで開いてください

## 確認用スクリプト

Node.js 22 以降で動きます。追加のパッケージは不要です。

```sh
node tools/check.mjs        # 掲載コードのずれとリンク切れを調べる
node tools/check.mjs --fix  # 見本と CSS を掲載コードへ書き写す
node tools/view.mjs         # Edge で表示を調べる（Windows）
```

## ライセンス

コードは MIT-0、解説の文章は CC BY 4.0 です。詳しくは `LICENSE` をご覧ください。
