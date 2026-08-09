# 上传到 GitHub

项目目录已经初始化为 `main` 分支，但没有替你写入 Git 身份、创建远程仓库或提交代码。

## 1. 配置提交身份

如果本机尚未配置 Git 身份：

```powershell
git config --global user.name "你的 GitHub 显示名"
git config --global user.email "你的 GitHub 邮箱或 noreply 邮箱"
```

## 2. 创建首个提交

```powershell
Set-Location C:\path\to\calendar-desktop
git add .
git commit -m "feat: release 日历桌面 1.0.0"
```

`bin`、`dist`、`node_modules`、测试仓库和本地设置已被 `.gitignore` 排除，不应手动强制加入。

## 3. 创建并连接 GitHub 仓库

在 GitHub 新建一个空仓库，建议名称为 `calendar-desktop`；不要勾选自动创建 README、License 或 `.gitignore`。然后执行：

```powershell
git remote add origin https://github.com/你的用户名/calendar-desktop.git
git push -u origin main
```

## 4. 触发首个 Release

```powershell
git tag v1.0.0
git push origin v1.0.0
```

GitHub Actions 会运行测试、构建 Windows ZIP，并创建 Release。若工作流失败，不要手工提交 `dist`；先打开 Actions 日志修复失败原因，再重新发布一个新版本标签。
