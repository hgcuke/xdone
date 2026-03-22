"""
xdone - SQLite 数据库模块
"""
import sqlite3
import os
from datetime import datetime

DATABASE = 'data/xdone.db'


def get_db():
    """获取数据库连接"""
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """初始化数据库表"""
    # 确保数据目录存在
    os.makedirs('data', exist_ok=True)
    
    conn = get_db()
    cursor = conn.cursor()
    
    # 创建列表表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS lists (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            tag TEXT DEFAULT '',
            sort_order INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # 迁移：将 color 列改为 tag 列（如果存在 color 列）
    try:
        cursor.execute("SELECT color FROM lists LIMIT 1")
        # 如果存在 color 列，需要迁移数据
        cursor.execute("ALTER TABLE lists RENAME COLUMN color TO tag")
    except sqlite3.OperationalError:
        pass  # color 列不存在，无需迁移
    
    # 确保 tag 列存在
    try:
        cursor.execute("SELECT tag FROM lists LIMIT 1")
    except sqlite3.OperationalError:
        cursor.execute("ALTER TABLE lists ADD COLUMN tag TEXT DEFAULT ''")
    
    # 创建任务表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            list_id INTEGER NOT NULL,
            parent_id INTEGER DEFAULT NULL,
            title TEXT NOT NULL,
            note TEXT DEFAULT '',
            priority INTEGER DEFAULT 0,
            due_date DATE,
            completed INTEGER DEFAULT 0,
            completed_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (list_id) REFERENCES lists (id),
            FOREIGN KEY (parent_id) REFERENCES tasks (id) ON DELETE CASCADE
        )
    ''')
    
    # 迁移：确保 parent_id 列存在
    try:
        cursor.execute("SELECT parent_id FROM tasks LIMIT 1")
    except sqlite3.OperationalError:
        cursor.execute("ALTER TABLE tasks ADD COLUMN parent_id INTEGER DEFAULT NULL")
    
    # 创建默认的"今日"列表（如果不存在）
    cursor.execute('''
        INSERT OR IGNORE INTO lists (id, name, tag, sort_order)
        VALUES (1, '今日', '', -1)
    ''')
    
    # 创建设置表
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            auth_enabled INTEGER DEFAULT 0,
            password_hash TEXT DEFAULT '',
            timezone TEXT DEFAULT 'Asia/Shanghai'
        )
    ''')
    
    # 插入默认设置
    cursor.execute('''
        INSERT OR IGNORE INTO settings (id, auth_enabled, password_hash, timezone)
        VALUES (1, 0, '', 'Asia/Shanghai')
    ''')
    
    conn.commit()
    conn.close()


# ========== 设置操作 ==========

def get_settings():
    """获取设置"""
    conn = get_db()
    row = conn.execute('SELECT * FROM settings WHERE id = 1').fetchone()
    conn.close()
    if row:
        return dict(row)
    return {'auth_enabled': 0, 'password_hash': '', 'timezone': 'Asia/Shanghai'}


def update_settings(auth_enabled=None, password_hash=None, timezone=None):
    """更新设置"""
    conn = get_db()
    updates = []
    params = []
    
    if auth_enabled is not None:
        updates.append('auth_enabled = ?')
        params.append(1 if auth_enabled else 0)
    if password_hash is not None:
        updates.append('password_hash = ?')
        params.append(password_hash)
    if timezone is not None:
        updates.append('timezone = ?')
        params.append(timezone)
    
    if updates:
        sql = f"UPDATE settings SET {', '.join(updates)} WHERE id = 1"
        conn.execute(sql, params)
        conn.commit()
    
    conn.close()
    return get_settings()


# ========== 列表操作 ==========

def get_all_lists():
    """获取所有列表"""
    conn = get_db()
    lists = conn.execute(
        'SELECT * FROM lists ORDER BY sort_order, id'
    ).fetchall()
    conn.close()
    return [dict(row) for row in lists]


def get_list_by_id(list_id):
    """根据ID获取列表"""
    conn = get_db()
    row = conn.execute(
        'SELECT * FROM lists WHERE id = ?', (list_id,)
    ).fetchone()
    conn.close()
    return dict(row) if row else None


def create_list(name, tag=''):
    """创建新列表"""
    conn = get_db()
    cursor = conn.execute(
        'INSERT INTO lists (name, tag) VALUES (?, ?)',
        (name, tag)
    )
    list_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return get_list_by_id(list_id)


def update_list(list_id, name=None, tag=None):
    """更新列表"""
    conn = get_db()
    updates = []
    params = []
    if name is not None:
        updates.append('name = ?')
        params.append(name)
    if tag is not None:
        updates.append('tag = ?')
        params.append(tag)
    if updates:
        params.append(list_id)
        conn.execute(
            f"UPDATE lists SET {', '.join(updates)} WHERE id = ?",
            params
        )
        conn.commit()
    conn.close()
    return get_list_by_id(list_id)


def delete_list(list_id):
    """删除列表及其所有任务"""
    # 不能删除"今日"列表（id=1）
    if list_id == 1:
        return False
    conn = get_db()
    conn.execute('DELETE FROM tasks WHERE list_id = ?', (list_id,))
    conn.execute('DELETE FROM lists WHERE id = ?', (list_id,))
    conn.commit()
    conn.close()
    return True


# ========== 任务操作 ==========

def get_tasks(list_id=None, completed=None, priority=None, parent_id=None):
    """获取任务列表"""
    conn = get_db()
    query = 'SELECT * FROM tasks WHERE 1=1'
    params = []
    
    if list_id is not None:
        query += ' AND list_id = ?'
        params.append(list_id)
    if completed is not None:
        query += ' AND completed = ?'
        params.append(1 if completed else 0)
    if priority is not None:
        query += ' AND priority = ?'
        params.append(priority)
    if parent_id is not None:
        query += ' AND parent_id = ?'
        params.append(parent_id)
    else:
        # 默认只获取父任务（没有parent_id的）
        query += ' AND parent_id IS NULL'
    
    query += ' ORDER BY completed ASC, priority DESC, created_at DESC'
    
    tasks = conn.execute(query, params).fetchall()
    conn.close()
    return [dict(row) for row in tasks]


def get_subtasks(parent_id):
    """获取子任务列表"""
    conn = get_db()
    tasks = conn.execute(
        'SELECT * FROM tasks WHERE parent_id = ? ORDER BY created_at ASC',
        (parent_id,)
    ).fetchall()
    conn.close()
    return [dict(row) for row in tasks]


def get_task_with_subtasks(task_id):
    """获取任务及其子任务"""
    task = get_task_by_id(task_id)
    if task:
        task['subtasks'] = get_subtasks(task_id)
    return task


def get_task_by_id(task_id):
    """根据ID获取任务"""
    conn = get_db()
    row = conn.execute(
        'SELECT * FROM tasks WHERE id = ?', (task_id,)
    ).fetchone()
    conn.close()
    return dict(row) if row else None


def create_task(list_id, title, note='', priority=0, due_date=None, parent_id=None):
    """创建新任务"""
    conn = get_db()
    cursor = conn.execute(
        '''INSERT INTO tasks 
           (list_id, parent_id, title, note, priority, due_date, updated_at) 
           VALUES (?, ?, ?, ?, ?, ?, ?)''',
        (list_id, parent_id, title, note, priority, due_date, datetime.now())
    )
    task_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return get_task_by_id(task_id)


def update_task(task_id, **kwargs):
    """更新任务"""
    allowed_fields = ['title', 'note', 'priority', 'due_date', 'list_id', 'parent_id']
    updates = []
    params = []
    
    for field in allowed_fields:
        if field in kwargs:
            updates.append(f'{field} = ?')
            params.append(kwargs[field])
    
    if updates:
        updates.append('updated_at = ?')
        params.append(datetime.now())
        params.append(task_id)
        
        conn = get_db()
        conn.execute(
            f"UPDATE tasks SET {', '.join(updates)} WHERE id = ?",
            params
        )
        conn.commit()
        conn.close()
    
    return get_task_by_id(task_id)


def toggle_task_complete(task_id):
    """切换任务完成状态"""
    conn = get_db()
    task = conn.execute(
        'SELECT completed FROM tasks WHERE id = ?', (task_id,)
    ).fetchone()
    
    if task:
        new_status = 0 if task['completed'] else 1
        completed_at = datetime.now() if new_status else None
        conn.execute(
            'UPDATE tasks SET completed = ?, completed_at = ?, updated_at = ? WHERE id = ?',
            (new_status, completed_at, datetime.now(), task_id)
        )
        conn.commit()
    
    conn.close()
    return get_task_by_id(task_id)


def delete_task(task_id):
    """删除任务及其子任务"""
    conn = get_db()
    # 先删除所有子任务
    conn.execute('DELETE FROM tasks WHERE parent_id = ?', (task_id,))
    # 再删除任务本身
    conn.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
    conn.commit()
    conn.close()
    return True


def get_subtask_completion_stats(parent_id):
    """获取子任务完成统计"""
    conn = get_db()
    query = '''
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed
        FROM tasks
        WHERE parent_id = ?
    '''
    row = conn.execute(query, (parent_id,)).fetchone()
    conn.close()
    if row:
        return {
            'total': row['total'] or 0,
            'completed': row['completed'] or 0,
            'all_completed': row['total'] > 0 and row['total'] == row['completed']
        }
    return {'total': 0, 'completed': 0, 'all_completed': False}


def clear_completed_tasks(list_id=None):
    """清除已完成任务"""
    conn = get_db()
    query = 'DELETE FROM tasks WHERE completed = 1'
    params = []
    
    if list_id:
        query += ' AND list_id = ?'
        params.append(list_id)
    
    cursor = conn.execute(query, params)
    deleted_count = cursor.rowcount
    conn.commit()
    conn.close()
    return deleted_count


# ========== 统计功能 ==========

def get_task_stats(list_id=None):
    """获取任务统计"""
    conn = get_db()
    query = '''
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed,
            SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END) as pending
        FROM tasks
    '''
    params = []
    
    if list_id:
        query += ' WHERE list_id = ?'
        params.append(list_id)
    
    row = conn.execute(query, params).fetchone()
    conn.close()
    return dict(row) if row else {'total': 0, 'completed': 0, 'pending': 0}


# 初始化数据库
if __name__ == '__main__':
    init_db()
    print("数据库初始化完成！")
