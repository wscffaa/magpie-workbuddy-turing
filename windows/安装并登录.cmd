@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
title WorkBuddy Code - Magpie

for %%I in (magpie.com) do set "MP=%%~$PATH:I"
if not defined MP if exist "%LOCALAPPDATA%\Programs\magpie\magpie.com" set "MP=%LOCALAPPDATA%\Programs\magpie\magpie.com"
if not defined MP (
    echo 没有找到 Magpie。请先使用 Windows 安装版，或将 magpie.com 所在目录加入 PATH。
    goto failed
)
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
    echo 请先安装 Node.js 20 或更新版本，然后重新运行。
    goto failed
)

echo [1/3] 检查腾讯 CodeBuddy Agent SDK
node.exe -e "for(const [name,v] of Object.entries(require('./package.json').dependencies))if(require('./node_modules/'+name+'/package.json').version!==v)process.exit(1);import('./opencode.mjs')" >nul 2>&1
if not errorlevel 1 goto ready
echo 首次使用需要下载插件依赖，请等待安装完成。
call npm.cmd ci --omit=dev --ignore-scripts --no-fund --no-audit
if errorlevel 1 goto failed
node.exe -e "import('./opencode.mjs')"
if errorlevel 1 goto failed

:ready
node.exe --check login-worker.mjs
if errorlevel 1 goto failed
echo [2/3] 将当前文件夹注册到 Magpie，请保留这个文件夹。
"%MP%" plugin add "%CD%"
if errorlevel 1 goto failed
echo [3/3] 请在腾讯页面完成登录。已有有效登录时会直接连接。
"%MP%" plugin login workbuddy-win
if errorlevel 1 goto failed
echo 已连接。请在 Magpie 中选择 workbuddy-win/auto 开始对话。
popd
pause
exit /b 0

:failed
echo 未能完成操作，请查看上方错误信息。请勿分享完整登录链接或凭据。
popd
pause
exit /b 1
