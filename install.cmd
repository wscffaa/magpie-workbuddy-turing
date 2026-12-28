@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
title WorkBuddy - Magpie

for %%I in (magpie.com) do set "MP=%%~$PATH:I"
if not defined MP if exist "%LOCALAPPDATA%\Programs\magpie\magpie.com" set "MP=%LOCALAPPDATA%\Programs\magpie\magpie.com"
if not defined MP (
    echo 未找到 magpie.com，请先安装 Windows 版 Magpie。
    goto failed
)
if not exist "opencode.mjs" (
    echo 请先完整解压插件，再运行 install.cmd。
    goto failed
)

echo Windows 安装不会编译 macOS 图灵盾桥接模块。注册成功不代表设备验证已生效。
echo 正在注册 WorkBuddy 和 WorkBuddy AI。Magpie 从当前目录加载插件，请保留此文件夹。
"%MP%" plugin add "%CD%"
if errorlevel 1 goto failed

echo 插件已注册。请阅读 Magpie 的提示，自行决定是否登录国内版 WorkBuddy。
echo 也可以稍后在 Magpie 中选择 WorkBuddy account ^(browser^) 登录。
"%MP%" plugin login workbuddy 1
if errorlevel 1 (
    echo 本次未完成登录。已注册的插件会保留。
    goto failed
)
echo 已登录 WorkBuddy。请在 Magpie 中选择 workbuddy 下的模型。
popd
pause
exit /b 0

:failed
popd
pause
exit /b 1
