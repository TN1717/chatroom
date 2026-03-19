#!/usr/bin/env python3
"""
多人聊天室后端 - Flask + SocketIO
支持: 实时消息, 文件上传, 历史记录, 图片粘贴上传
"""

import os
import json
import base64
import uuid
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_socketio import SocketIO, join_room, leave_room, send, emit

app = Flask(__name__)
app.config['SECRET_KEY'] = 'morrow-chat-secret-key'
app.config['UPLOAD_FOLDER'] = 'uploads'
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024  # 50MB max

socketio = SocketIO(app, cors_allowed_origins="*", ping_timeout=60, ping_interval=25)

# 确保目录存在
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# 历史记录文件
HISTORY_FILE = 'chat_history.json'

# 加载历史记录
def load_history():
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except:
            return []
    return []

# 保存历史记录
def save_history(history):
    # 只保留最近500条
    history = history[-500:]
    with open(HISTORY_FILE, 'w', encoding='utf-8') as f:
        json.dump(history, f, ensure_ascii=False, indent=2)

# 获取用户列表
def get_online_users():
    return list(USERS.values()) if 'USERS' in globals() else []

USERS = {}  # sid -> username

# React 前端 dist 目录
REACT_DIST = os.path.join(os.path.dirname(__file__), 'chat-frontend', 'dist')

@app.route('/')
def index():
    return send_from_directory(REACT_DIST, 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    # 先尝试 static 目录
    static_path = os.path.join(REACT_DIST, 'static', filename)
    if os.path.exists(static_path):
        return send_from_directory(os.path.join(REACT_DIST, 'static'), filename)
    # 其他文件从 dist 根目录
    return send_from_directory(REACT_DIST, filename)

@app.route('/uploads/<path:filename>')
def uploaded_file(filename):
    upload_folder = os.path.join(os.path.dirname(__file__), 'uploads')
    return send_from_directory(upload_folder, filename)

@app.route('/api/clear-history', methods=['POST'])
def clear_history():
    """清空聊天历史"""
    if os.path.exists(HISTORY_FILE):
        os.remove(HISTORY_FILE)
    return jsonify({'success': True})

@app.route('/api/history')
def get_history():
    """获取聊天历史"""
    history = load_history()
    return jsonify({'history': history[-100:]})  # 返回最近100条

@app.route('/api/upload', methods=['POST'])
def upload_file():
    """文件上传"""
    if 'file' not in request.files:
        # 检查Base64图片
        data = request.get_json()
        if data and 'image' in data:
            try:
                image_data = base64.b64decode(data['image'])
                filename = f"{uuid.uuid4().hex}.png"
                filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
                with open(filepath, 'wb') as f:
                    f.write(image_data)
                return jsonify({'success': True, 'url': f'/uploads/{filename}', 'type': 'image'})
            except:
                return jsonify({'success': False, 'error': 'Invalid image data'}), 400
    
    file = request.files.get('file')
    if file.filename == '':
        return jsonify({'success': False, 'error': 'No file selected'}), 400
    
    # 安全检查
    filename = f"{uuid.uuid4().hex}_{file.filename}"
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    file.save(filepath)
    
    # 判断类型
    file_type = 'file'
    if file.content_type and file.content_type.startswith('image/'):
        file_type = 'image'
    
    return jsonify({
        'success': True, 
        'url': f'/uploads/{filename}', 
        'filename': file.filename,
        'type': file_type
    })

# SocketIO 事件
@socketio.on('connect')
def handle_connect():
    print(f'Client connected: {request.sid}')

@socketio.on('disconnect')
def handle_disconnect():
    if request.sid in USERS:
        username = USERS[request.sid]
        del USERS[request.sid]
        emit('user_left', {'username': username, 'users': list(USERS.values())}, broadcast=True)
        print(f'User disconnected: {username}')

@socketio.on('join')
def handle_join(data):
    username = data.get('username', 'Anonymous')
    USERS[request.sid] = username
    
    join_room('chat')
    
    # 发送欢迎消息
    emit('user_joined', {
        'username': username,
        'users': list(USERS.values()),
        'message': f'👋 {username} 加入了聊天室'
    }, broadcast=True)
    
    # 发送系统消息
    system_msg = {
        'id': str(uuid.uuid4()),
        'type': 'system',
        'content': f'欢迎 {username} 加入聊天室！当前在线 {len(USERS)} 人',
        'timestamp': datetime.now().isoformat()
    }
    emit('message', system_msg)

@socketio.on('chat_message')
def handle_message(data):
    username = USERS.get(request.sid, 'Anonymous')
    content = data.get('content', '')
    msg_type = data.get('type', 'text')  # text, image, file
    
    message = {
        'id': str(uuid.uuid4()),
        'type': msg_type,
        'content': content,
        'username': username,
        'timestamp': datetime.now().isoformat()
    }
    
    # 保存到历史
    history = load_history()
    history.append(message)
    save_history(history)
    
    # 广播消息
    emit('message', message, broadcast=True)

@socketio.on('typing')
def handle_typing(data):
    username = USERS.get(request.sid, 'Anonymous')
    emit('user_typing', {'username': username}, broadcast=True, include_self=False)

if __name__ == '__main__':
    print("🚀 聊天室服务启动: http://127.0.0.1:5000")
    socketio.run(app, host='0.0.0.0', port=5000, allow_unsafe_werkzeug=True)
