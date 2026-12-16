// 補助のボタンを付けます。JavaScript が無効なら、ボタンは出ません。

// 掲載コードのコピーボタン
for (const block of document.querySelectorAll(".site-code")) {
  const code = block.querySelector("code");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "site-button";
  button.textContent = "コピー";
  button.setAttribute("aria-live", "polite");

  let timer;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "コピーしました";
    } catch {
      // 書き込めない環境では、手でコピーできるよう全体を選択します。
      getSelection().selectAllChildren(code);
      button.textContent = "選択しました（手動でコピー）";
    }
    clearTimeout(timer);
    timer = setTimeout(() => { button.textContent = "コピー"; }, 3000);
  });

  block.querySelector(".site-code__bar").append(button);
}

// 見本の CSS を外すボタン。class を外すので、ほかの見本には影響しません。
// 続けて並ぶ見本は、1つのボタンでまとめて切り替えます。
for (const sample of document.querySelectorAll(".site-main > .nbz")) {
  if (sample.previousElementSibling?.matches(".nbz")) continue;
  const group = [];
  for (let el = sample; el?.matches(".nbz"); el = el.nextElementSibling) {
    group.push(el, ...el.querySelectorAll("[class]"));
  }
  const classes = group.map((el) => [el, el.className]);

  const bar = document.createElement("div");
  bar.className = "site-sample-bar";
  const state = document.createElement("p");
  state.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "site-button";

  let styled = true;
  const show = () => {
    for (const [el, name] of classes) {
      if (styled) el.className = name;
      else el.removeAttribute("class");
    }
    state.textContent = styled ? "CSS あり" : "CSS なし（HTML だけの表示）";
    button.textContent = styled ? "CSSを外す" : "CSSを戻す";
  };
  button.addEventListener("click", () => {
    styled = !styled;
    show();
  });

  show();
  bar.append(state, button);
  sample.before(bar);
}
