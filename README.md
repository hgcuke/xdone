# xdone - 个人待办应用

一个简洁、高效的个人待办事项管理应用。

## 技术栈

- **后端**: Python + Flask + SQLite
- **前端**: 原生 HTML/CSS/JavaScript
- **样式**: CSS 变量（支持亮暗模式）

## 项目结构

```
xdone/
├── app.py              # Flask 后端主程序
├── database.py         # SQLite 数据库操作
├── data/               # 数据目录（SQLite 文件）
│   └── xdone.db
├── static/             # 前端静态文件
│   ├── index.html      # 主页面
│   ├── style.css       # 样式表（支持亮暗模式）
│   └── app.js          # 前端逻辑
└── README.md           # 说明文档
```

## 安装运行

### 1. 安装依赖

```bash
pip install flask
```

### 2. 启动应用

```bash
cd xdone
python app.py
```

### 3. 访问应用

打开浏览器访问: http://127.0.0.1:5000

## 数据备份

SQLite 数据库文件位于 `data/xdone.db`，直接复制此文件即可备份数据。