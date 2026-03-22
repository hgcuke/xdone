"""
xdone - 个人待办应用
Python Flask 后端 API
"""
from flask import Flask, request, jsonify, send_from_directory
from database import (
    init_db, get_all_lists, get_list_by_id, create_list,
    update_list, delete_list, get_tasks, get_task_by_id,
    create_task, update_task, toggle_task_complete, delete_task,
    get_task_stats, clear_completed_tasks, get_subtasks, 
    get_subtask_completion_stats, get_task_with_subtasks,
    get_settings, update_settings
)
import os
import bcrypt
import jwt
from datetime import datetime, timedelta
from functools import wraps

app = Flask(__name__)
# 使用固定密钥或环境变量，确保重启后 token 仍然有效
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'xdone-fixed-secret-key-2024')  # 用于 JWT 签名

# 初始化数据库
init_db()

# 创建默认列表（如果没有）
@app.before_request
def create_default_list():
    # 跳过静态文件和认证相关请求
    if request.path.startswith('/login') or request.path.startswith('/api/auth'):
        return
    lists = get_all_lists()
    if not lists:
        create_list('默认列表', '#4A90D9')


# ========== 认证装饰器 ==========

def require_auth(f):
    """需要认证的装饰器"""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        settings = get_settings()
        
        # 如果认证未开启，直接通过
        if not settings['auth_enabled']:
            return f(*args, **kwargs)
        
        # 检查 token
        token = None
        auth_header = request.headers.get('Authorization')
        if auth_header and auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
        
        if not token:
            return jsonify({'error': '需要登录', 'auth_required': True}), 401
        
        try:
            jwt.decode(token, app.config['SECRET_KEY'], algorithms=['HS256'])
        except jwt.ExpiredSignatureError:
            return jsonify({'error': '登录已过期', 'auth_required': True}), 401
        except jwt.InvalidTokenError:
            return jsonify({'error': '无效的登录凭证', 'auth_required': True}), 401
        
        return f(*args, **kwargs)
    
    return decorated_function


# ========== 静态文件服务 ==========

@app.route('/login')
def login_page():
    """登录页面"""
    return send_from_directory('static', 'login.html')

@app.route('/')
def index():
    return send_from_directory('static', 'index.html')

@app.route('/<path:path>')
def static_files(path):
    return send_from_directory('static', path)


# ========== 认证 API ==========

@app.route('/api/auth/status', methods=['GET'])
def api_auth_status():
    """获取认证状态"""
    settings = get_settings()
    return jsonify({
        'auth_enabled': bool(settings['auth_enabled']),
        'has_password': bool(settings['password_hash'])
    })


@app.route('/api/auth/login', methods=['POST'])
def api_login():
    """登录验证"""
    data = request.json
    password = data.get('password', '')
    
    settings = get_settings()
    
    # 如果认证未开启，直接返回成功
    if not settings['auth_enabled']:
        return jsonify({'success': True, 'token': None})
    
    # 验证密码
    if not settings['password_hash']:
        return jsonify({'error': '未设置密码'}), 400
    
    if bcrypt.checkpw(password.encode('utf-8'), settings['password_hash'].encode('utf-8')):
        # 生成 JWT token
        token = jwt.encode(
            {'exp': datetime.utcnow() + timedelta(days=7)},
            app.config['SECRET_KEY'],
            algorithm='HS256'
        )
        return jsonify({'success': True, 'token': token})
    else:
        return jsonify({'error': '密码错误'}), 401


@app.route('/api/auth/logout', methods=['POST'])
def api_logout():
    """退出登录（前端只需删除 token）"""
    return jsonify({'success': True})


@app.route('/api/auth/password', methods=['PUT'])
@require_auth
def api_update_password():
    """修改密码"""
    data = request.json
    new_password = data.get('new_password', '').strip()
    
    # 生成密码哈希
    password_hash = bcrypt.hashpw(new_password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
    update_settings(password_hash=password_hash)
    
    return jsonify({'success': True})


@app.route('/api/settings', methods=['GET'])
@require_auth
def api_get_settings():
    """获取设置"""
    settings = get_settings()
    return jsonify({
        'auth_enabled': bool(settings['auth_enabled']),
        'timezone': settings['timezone']
    })


@app.route('/api/settings', methods=['PUT'])
@require_auth
def api_update_settings():
    """更新设置"""
    data = request.json
    settings = get_settings()
    
    auth_enabled = data.get('auth_enabled')
    timezone = data.get('timezone')
    
    # 如果开启认证，必须提供密码
    if auth_enabled:
        if not data.get('new_password'):
            return jsonify({'error': '开启认证必须设置密码'}), 400
        new_password = data.get('new_password', '').strip()
        password_hash = bcrypt.hashpw(new_password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
        update_settings(auth_enabled=True, password_hash=password_hash, timezone=timezone)
    elif auth_enabled is False:
        # 关闭认证时清除密码
        update_settings(auth_enabled=False, password_hash='', timezone=timezone)
    else:
        update_settings(auth_enabled=auth_enabled, timezone=timezone)
    
    return jsonify({'success': True})


# ========== 列表 API ==========

@app.route('/api/lists', methods=['GET'])
@require_auth
def api_get_lists():
    """获取所有列表"""
    lists = get_all_lists()
    # 为每个列表添加统计
    for lst in lists:
        stats = get_task_stats(lst['id'])
        lst['stats'] = stats
    return jsonify(lists)


@app.route('/api/lists', methods=['POST'])
@require_auth
def api_create_list():
    """创建新列表"""
    data = request.json
    name = data.get('name', '').strip()
    tag = data.get('tag', '')
    
    if not name:
        return jsonify({'error': '项目名称不能为空'}), 400
    
    lst = create_list(name, tag)
    lst['stats'] = {'total': 0, 'completed': 0, 'pending': 0}
    return jsonify(lst), 201


@app.route('/api/lists/<int:list_id>', methods=['PUT'])
@require_auth
def api_update_list(list_id):
    """更新列表"""
    data = request.json
    lst = update_list(
        list_id,
        name=data.get('name'),
        tag=data.get('tag')
    )
    if lst:
        lst['stats'] = get_task_stats(list_id)
        return jsonify(lst)
    return jsonify({'error': '项目不存在'}), 404


@app.route('/api/lists/<int:list_id>', methods=['DELETE'])
@require_auth
def api_delete_list(list_id):
    """删除列表"""
    # 不能删除"今日"列表
    if list_id == 1:
        return jsonify({'error': '不能删除"今日"项目'}), 400
    
    # 检查是否是最后一个项目
    lists = get_all_lists()
    if len(lists) <= 1:
        return jsonify({'error': '不能删除最后一个项目'}), 400

    result = delete_list(list_id)
    if result:
        return jsonify({'success': True})
    return jsonify({'error': '删除失败'}), 400


@app.route('/api/lists/<int:list_id>/clear', methods=['POST'])
@require_auth
def api_clear_completed(list_id):
    """清除项目中的已完成任务"""
    count = clear_completed_tasks(list_id)
    return jsonify({'success': True, 'deleted': count})


# ========== 任务 API ==========

@app.route('/api/tasks', methods=['GET'])
@require_auth
def api_get_tasks():
    """获取任务列表"""
    list_id = request.args.get('list_id', type=int)
    completed = request.args.get('completed')
    parent_id = request.args.get('parent_id')
    
    # 处理 completed 参数
    if completed is not None:
        completed = completed.lower() == 'true'
    
    # 处理 parent_id 参数
    if parent_id is not None:
        if parent_id.lower() == 'null' or parent_id == '':
            parent_id = None
        else:
            parent_id = int(parent_id)
    
    tasks = get_tasks(list_id=list_id, completed=completed, parent_id=parent_id)
    
    # 为每个父任务添加子任务统计信息
    for task in tasks:
        if parent_id is None:  # 只给父任务添加
            stats = get_subtask_completion_stats(task['id'])
            task['subtask_stats'] = stats
    
    return jsonify(tasks)


@app.route('/api/tasks', methods=['POST'])
@require_auth
def api_create_task():
    """创建新任务"""
    data = request.json
    
    list_id = data.get('list_id')
    parent_id = data.get('parent_id')
    title = data.get('title', '').strip()
    note = data.get('note', '').strip()
    priority = data.get('priority', 0)
    due_date = data.get('due_date')
    
    print(f"Creating task: list_id={list_id}, parent_id={parent_id}, title={title}")
    
    if not list_id:
        # 使用第一个项目
        lists = get_all_lists()
        if lists:
            list_id = lists[0]['id']
        else:
            return jsonify({'error': '没有可用的项目'}), 400
    
    if not title:
        return jsonify({'error': '任务标题不能为空'}), 400
    
    # 如果指定了父任务，验证父任务存在
    if parent_id:
        parent = get_task_by_id(parent_id)
        print(f"Parent task lookup: {parent}")
        if not parent:
            return jsonify({'error': '父任务不存在'}), 404
        # 继承父任务的list_id
        list_id = parent['list_id']
    
    task = create_task(list_id, title, note, priority, due_date, parent_id)
    print(f"Created task: {task}")
    return jsonify(task), 201


@app.route('/api/tasks/<int:task_id>', methods=['GET'])
@require_auth
def api_get_task(task_id):
    """获取单个任务"""
    task = get_task_with_subtasks(task_id)
    if task:
        # 添加子任务统计
        stats = get_subtask_completion_stats(task_id)
        task['subtask_stats'] = stats
        return jsonify(task)
    return jsonify({'error': '任务不存在'}), 404


@app.route('/api/tasks/<int:task_id>', methods=['PUT'])
@require_auth
def api_update_task(task_id):
    """更新任务"""
    data = request.json
    
    updates = {}
    if 'title' in data:
        updates['title'] = data['title'].strip()
    if 'note' in data:
        updates['note'] = data['note'].strip()
    if 'priority' in data:
        updates['priority'] = data['priority']
    if 'due_date' in data:
        updates['due_date'] = data['due_date']
    if 'list_id' in data:
        updates['list_id'] = data['list_id']
    if 'parent_id' in data:
        updates['parent_id'] = data['parent_id']
    
    task = update_task(task_id, **updates)
    if task:
        # 添加子任务统计
        stats = get_subtask_completion_stats(task_id)
        task['subtask_stats'] = stats
        return jsonify(task)
    return jsonify({'error': '任务不存在'}), 404


@app.route('/api/tasks/<int:task_id>/toggle', methods=['POST'])
@require_auth
def api_toggle_task(task_id):
    """切换任务完成状态"""
    task = get_task_by_id(task_id)
    if not task:
        return jsonify({'error': '任务不存在'}), 404
    
    # 如果是父任务，检查是否所有子任务都已完成
    if task.get('parent_id') is None:
        stats = get_subtask_completion_stats(task_id)
        # 如果要标记为完成，但子任务未完成，则拒绝
        if not task.get('completed') and not stats['all_completed'] and stats['total'] > 0:
            return jsonify({'error': '请先完成所有子任务', 'subtask_stats': stats}), 400
    
    task = toggle_task_complete(task_id)
    return jsonify(task)


@app.route('/api/tasks/<int:task_id>', methods=['DELETE'])
@require_auth
def api_delete_task(task_id):
    """删除任务"""
    delete_task(task_id)
    return jsonify({'success': True})


# ========== 统计 API ==========

@app.route('/api/stats', methods=['GET'])
@require_auth
def api_get_stats():
    """获取统计信息"""
    list_id = request.args.get('list_id', type=int)
    stats = get_task_stats(list_id)
    return jsonify(stats)


@app.route('/api/tasks/<int:task_id>/subtasks', methods=['GET'])
@require_auth
def api_get_subtasks(task_id):
    """获取子任务列表"""
    task = get_task_by_id(task_id)
    if not task:
        return jsonify({'error': '任务不存在'}), 404
    
    subtasks = get_subtasks(task_id)
    return jsonify(subtasks)


if __name__ == '__main__':
    print("=" * 50)
    print("xdone 待办应用启动中...")
    print("访问地址: http://127.0.0.1:5000")
    print("=" * 50)
    app.run(debug=True, port=5000)
