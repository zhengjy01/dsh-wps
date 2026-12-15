# Changelog

本项目的所有重要变更都记录在这里。
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.4] - 2026-12-15

### 兼容性

- 兼容范围扩大为 `^0.1.0-rc.6 || ^0.2.0-rc.1 || ^0.3.0-alpha.1`：在保留对 0.1.x、0.2.x 支持的同时，覆盖 0.3.0-alpha.1、0.3.0-rc.1、0.3.0-rc.2 等全部已发布的 0.3 rc/alpha 版本（以及后续 0.3.x）；`engines.dsh` 与官方 DSH `peerDependencies` 同步更新。
- 客户端迁移到 **React 19**（DSH 0.2.3-alpha.2 起客户端运行时）：`react` / `react-dom` 依赖与类型升级到 `^19.3.1`，组件返回类型改用 React 19 可用的 `ReactElement`。
- 移除 `dsh.client.inject` 中已不存在的 `@deepseek-ai/dsh-client-runtime`，改为 `@deepseek-ai/dsh-client-ui-slots`。
- 重新构建宿主与浏览器产物（`lib/`）。

## [0.1.3] - 2026-12-07

### Fixed

- 「清除授权」不再永久销毁 supervisor：清除只断开连接，之后重新授权或「测试连接」可以正常重连（此前会一直报 `dsh-wps 已卸载`，必须重启进程）。
- 授权链接改由浏览器打开：`/api/dsh-wps/oauth/start` 返回 `authUrl`，设置面板用 `window.open` 在新标签页打开；服务端不再调用 `xdg-open` / `open` / `rundll32`，无桌面或远程部署也能完成授权。
- `wps_oauth_start` 工具改为返回一次性授权链接（5 分钟有效），不再阻塞等待浏览器授权；未授权时 `wps_test` 返回明确提示，而不是静默尝试打开浏览器。

## [0.1.2] - 2026-09-29

### 兼容性

- 声明兼容 **DSH 0.2.0-rc.2**：`peerDependencies` 中官方 DSH 包的版本范围追加 `^0.2.0-rc.2`。功能与行为无变化，仅解除新版 DSH 下的兼容告警。
