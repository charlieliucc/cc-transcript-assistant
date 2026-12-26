# CC转写校对助手 · CC Transcript Assistant

对照录音校对访谈稿和字幕，整理疑点、研究笔记与个案总结。校对过程可离线完成，文稿和音频在本机处理。应用不提供自动语音识别。

[CC 科研工具箱](https://github.com/charlieliucc/cc-research-toolbox) · [下载安装包](https://github.com/charlieliucc/cc-transcript-assistant/releases/latest) · [更新日志](CHANGELOG.md) · [反馈问题](https://github.com/charlieliucc/cc-transcript-assistant/issues)

## 下载与安装

| 平台 | 选择的文件 | 安装方式 |
| --- | --- | --- |
| macOS · Apple 芯片 | 以 `macOS-arm64.dmg` 结尾 | 打开磁盘映像，将应用拖入“应用程序” |
| Windows · x64 | 以 `Windows-x64.exe` 结尾 | 运行安装程序，按提示安装 |

安装包未经开发者证书签名，macOS 版未公证。可用 Release 中的 SHA256SUMS.txt 核对下载文件。升级前请保存进度、导出重要文稿的备份并退出旧版。**便携备份不含音频，请另行保留原始录音。**

## 校对一份访谈稿

1. 导入 DOCX、TXT、SRT 或 VTT，或新建文稿粘贴文字。Word 文件只导入文本。
2. 关联录音，点击时间标记定位播放。可调整速度、循环回听，或标记疑点稍后集中核查。
3. 为段落指定说话人和校对状态。按 Enter 拆段，按 Shift + Enter 在段内换行。用术语表预览批量替换，随时对照原稿和修改记录。
4. 在选中文字上记笔记，按项目归纳多次访谈，也可以直接完成单份文稿。进度默认自动保存在本机。
5. 导出 Word 或 TXT。研究笔记默认不附带。匿名选项只替换说话人标签，分享前请自行检查正文中的身份信息。

## 从源码运行

使用 Node.js 24 和 npm。在仓库根目录执行以下命令。

```sh
npm ci
npm run check
npm start
```

开发数据默认保存在 `.local-data/dev`。使用 `npm run dist:mac` 或 `npm run dist:win` 在对应系统构建安装包。源码不附带访谈材料或测试数据。提交问题时请移除可识别的个人信息和原始录音。

## 许可

本项目采用 [MIT 许可证](LICENSE)。第三方依赖遵循各自的许可证。
