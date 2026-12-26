# 应用标识

`logo.svg` 是可编辑的唯一设计源：蓝色圆角方形，白色声波与校对勾。界面直接使用 SVG，保持小尺寸及高分屏清晰。

- `logo.png`：1024 × 1024，无外留白，用于通用展示和 Windows/Linux 窗口。
- `icon.png`：1024 × 1024，含透明留白及轻阴影，用于 macOS Dock。
- `icon.icns`：macOS 应用包图标，包含 16–1024 像素及 Retina 尺寸。
- `icon.ico`：Windows 应用及安装程序图标，包含 16、24、32、48、64、128、256 像素。

修改 SVG 后运行 `npm run build:icons`，使用本机 Electron 离线重新生成这些文件；普通构建直接使用已生成的资源。`npm run build` 将 SVG 复制到界面资源目录；`npm run pack:local` 把原生图标写入应用包。
