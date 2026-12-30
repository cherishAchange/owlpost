# 阿咕邮局 · OwlPost

**阿咕替你捎话，也替你记路。** 在豆包、Gemini、ChatGPT 和 DeepSeek 之间传递选中的问答，换个模型接着聊。点侧栏里的接力记录或书签，就能回到原回答。

**Meet Agu, the owl behind OwlPost.** Bring selected turns to another AI for a second opinion or to keep chatting. Use the side panel to follow the conversation back to the original answer.

[下载 Chrome 扩展 v0.5.0](https://github.com/cherishAchange/owlpost/releases/download/v0.5.0/owlpost-0.5.0-chrome.zip) · [下载中英双语字幕演示视频 / Demo with Chinese and English subtitles (1080p · 2:30)](https://github.com/cherishAchange/owlpost/releases/download/v0.5.0/OwlPost-promo-with-music-compressed.mp4) · [隐私政策 / Privacy](PRIVACY.md)

## 快速安装 / Quick start

1. 下载上方的 `owlpost-0.5.0-chrome.zip`，解压到准备长期保留的文件夹。
2. 在 Chrome 打开 `chrome://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的文件夹。
3. 刷新已经打开的 AI 网页。在回答下方找到猫头鹰，试试「再看一眼」。点击工具栏的 OwlPost 图标可打开侧边栏。

Download and extract the Chrome ZIP. Open `chrome://extensions/`, enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`. Reload your AI tabs and hover over the owl below an answer.

扩展使用你在各网站已登录的账号和当前模型。确认后，预览文字会交给你选择的网站。发送前请检查是否包含敏感信息。

### 数据与限制

- 需要 Chrome 的侧边栏、本地存储权限及 `www.doubao.com`、`gemini.google.com`、`chatgpt.com` 和 `chat.deepseek.com` 四个站点的页面访问权限。没有自建转发服务。确认发送后，目标厂商会收到预览中的文字。
- 仅为发起并确认回显的检视与跨厂商接着聊保存问题/追问短标题、会话地址、消息与内容摘要、时间、类型和轮次关系；书签仅保存短标题、可选短备注（最多 80 字）与单轮定位摘要。标题与备注可能含敏感信息。本机不保存回答全文。
- 需要问题和整条回答都有可识别的原生复制按钮。图片、附件、动态组件、公式和复杂排版可能缺失。发送前检查预览，避免跨厂商传递敏感内容。
- ChatGPT 和 DeepSeek 的英文界面可能因控件差异影响操作。比较回复和生成中的临时回答不会作为正式答案收录。已有草稿、内容缺失、用户介入或按钮不唯一时停止。排版变化按段落内容核对，无法保证所有细节不变。发送后若未确认，请先检查目标页，不会自动重发。
- 回跳依赖原账号、会话地址、消息标识和版本摘要。历史消息未加载、回答重新生成、页面改版或多账号地址变化都可能影响定位。未匹配时停在会话页，保留原索引。旧版正文摘要与原生复制结果可能不同，旧记录可能无法高亮或接续。

### 从源码构建

使用 Node.js 24，执行 `npm ci` 和 `npm run build`，然后在 Chrome 加载 `.output/chrome-mv3`。已安装该目录的用户可在扩展管理页找到「阿咕邮局 · OwlPost」并点击「重新加载」，再刷新模型页面。

运行 `npm run dev` 启动开发模式，运行 `npm run zip` 生成扩展压缩包。

[版本进展与产品设计](docs/README.md) · [交互原型](docs/design/preview.html)

## 许可 / License

代码与技术文档采用 [MIT 许可证](LICENSE)。宣传视频、配乐和品牌素材保留权利，详见[素材与品牌说明](NOTICE.md)。

Code and technical documentation are MIT licensed. The promotional video, music and brand assets are excluded. See [NOTICE](NOTICE.md).
