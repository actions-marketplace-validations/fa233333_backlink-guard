# BacklinkGuard

文档构建通过了。你刚刚弄坏了哪些外部链接？

BacklinkGuard 用同一份外部引用清单，分别检查文档站变更前后的构建产物。它只报告从有效变为失效的引用，并且只对已收录的来源负责。

## 跑一次演示

```bash
git clone https://github.com/fa233333/backlink-guard.git
cd backlink-guard
npm ci
npm run build
npm run demo
```

演示使用 `examples/demo` 里的离线夹具。下面这张图里的数字由检查器算出，属于示例数据。

![BacklinkGuard 演示报告](docs/demo-report.png)

## 限制

- 不爬全网，不修改其他仓库。
- 跨站跳转保持待核实。

## 许可证

MIT，见 `LICENSE`。
