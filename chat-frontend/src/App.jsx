import { useState, useEffect, useRef } from 'react'
import { io } from 'socket.io-client'
import './App.css'

// 创建 Socket 连接
const socket = io('http://localhost:5000', {
  transports: ['websocket', 'polling'],
  reconnection: true
})

function App() {
  const [username, setUsername] = useState('')
  const [isJoined, setIsJoined] = useState(false)
  const [messages, setMessages] = useState([])
  const [onlineUsers, setOnlineUsers] = useState([])
  const [inputValue, setInputValue] = useState('')
  const [isConnected, setIsConnected] = useState(false)
  const [typingUser, setTypingUser] = useState('')
  const messagesEndRef = useRef(null)
  const fileInputRef = useRef(null)
  const imageInputRef = useRef(null)

  // 加载历史记录
  useEffect(() => {
    fetch('http://localhost:5000/api/history')
      .then(res => res.json())
      .then(data => {
        if (data.history) setMessages(data.history)
      })
      .catch(console.error)

    // Socket 事件监听
    socket.on('connect', () => setIsConnected(true))
    socket.on('disconnect', () => setIsConnected(false))
    
    socket.on('user_joined', (data) => {
      setOnlineUsers(data.users)
    })
    
    socket.on('user_left', (data) => {
      setOnlineUsers(data.users)
    })
    
    socket.on('message', (msg) => {
      setMessages(prev => [...prev, msg])
    })
    
    socket.on('user_typing', (data) => {
      setTypingUser(data.username)
      setTimeout(() => setTypingUser(''), 3000)
    })

    return () => {
      socket.off('connect')
      socket.off('disconnect')
      socket.off('user_joined')
      socket.off('user_left')
      socket.off('message')
      socket.off('user_typing')
    }
  }, [])

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleJoin = () => {
    if (!username.trim()) return
    socket.emit('join', { username })
    setIsJoined(true)
  }

  const handleSend = () => {
    if (!inputValue.trim()) return
    socket.emit('chat_message', { content: inputValue, type: 'text' })
    setInputValue('')
  }

  const handleKeyDown = (e) => {
    if (e.ctrlKey && e.key === 'Enter') handleSend()
    socket.emit('typing')
  }

  // 文件上传
  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    const formData = new FormData()
    formData.append('file', file)

    try {
      const res = await fetch('http://localhost:5000/api/upload', {
        method: 'POST',
        body: formData
      })
      const data = await res.json()
      if (data.success) {
        socket.emit('chat_message', {
          content: data.url,
          filename: data.filename,
          type: data.type
        })
      }
    } catch (err) {
      console.error('上传失败', err)
    }
    e.target.value = ''
  }

  // 图片上传
  const handleImageUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = async () => {
      const base64 = reader.result.split(',')[1]
      try {
        const res = await fetch('http://localhost:5000/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: base64 })
        })
        const data = await res.json()
        if (data.success) {
          socket.emit('chat_message', { content: data.url, type: 'image' })
        }
      } catch (err) {
        console.error('上传失败', err)
      }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  // 粘贴图片
  useEffect(() => {
    const handlePaste = async (e) => {
      const items = e.clipboardData?.items
      if (!items) return

      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault()
          const file = item.getAsFile()
          const reader = new FileReader()
          reader.onload = async () => {
            const base64 = reader.result.split(',')[1]
            try {
              const res = await fetch('http://localhost:5000/api/upload', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image: base64 })
              })
              const data = await res.json()
              if (data.success) {
                socket.emit('chat_message', { content: data.url, type: 'image' })
              }
            } catch (err) {
              console.error('粘贴上传失败', err)
            }
          }
          reader.readAsDataURL(file)
          break
        }
      }
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [])

  // 复制历史
  const copyHistory = async () => {
    let text = ''
    messages.forEach(msg => {
      const time = new Date(msg.timestamp).toLocaleString('zh-CN')
      if (msg.type === 'text') {
        text += `[${time}] ${msg.username}: ${msg.content}\n`
      } else if (msg.type === 'image') {
        text += `[${time}] ${msg.username}: [图片]\n`
      } else if (msg.type === 'file') {
        text += `[${time}] ${msg.username}: [文件]\n`
      }
    })
    try {
      await navigator.clipboard.writeText(text || '暂无历史')
      alert('✅ 已复制到剪贴板')
    } catch {
      alert('复制失败')
    }
  }

  // 清空历史
  const clearHistory = async () => {
    if (!confirm('确定清空所有聊天记录?')) return
    try {
      await fetch('http://localhost:5000/api/clear-history', { method: 'POST' })
      setMessages([])
      alert('✅ 已清空')
    } catch {
      alert('清空失败')
    }
  }

  if (!isJoined) {
    return (
      <div className="join-screen">
        <div className="join-card">
          <div className="logo">💬</div>
          <h1>Morrow Chat</h1>
          <p>欢迎来到聊天室</p>
          <input
            type="text"
            placeholder="请输入昵称"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
            maxLength={20}
          />
          <button onClick={handleJoin}>加入聊天</button>
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      {/* 侧边栏 */}
      <aside className="sidebar">
        <div className="logo">
          <span>💬</span>
          <span>Morrow</span>
        </div>
        <div className="online-users">
          <h3>在线用户 <span>{onlineUsers.length}</span></h3>
          <ul>
            {onlineUsers.map((user, i) => (
              <li key={i}>{user}</li>
            ))}
          </ul>
        </div>
        <div className="sidebar-footer">
          <button onClick={clearHistory}>🗑️ 清空历史</button>
        </div>
      </aside>

      {/* 主聊天区 */}
      <main className="chat">
        <header className="chat-header">
          <div>
            <h1>聊天室</h1>
            <span className={`status ${isConnected ? 'online' : 'offline'}`}>
              {isConnected ? '● 已连接' : '○ 连接中...'}
            </span>
          </div>
          <button onClick={copyHistory}>📋 复制历史</button>
        </header>

        <div className="messages">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={`message ${msg.username === username ? 'own' : ''} ${msg.type === 'system' ? 'system' : ''}`}
            >
              {msg.type !== 'system' && (
                <div className="avatar">{msg.username.charAt(0).toUpperCase()}</div>
              )}
              <div className="content">
                {msg.type !== 'system' && (
                  <div className="meta">
                    <span className="name">{msg.username}</span>
                    <span className="time">
                      {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                )}
                {msg.type === 'text' && <div className="bubble">{msg.content}</div>}
                {msg.type === 'image' && (
                  <div className="bubble">
                    <img src={msg.content} alt="图片" onClick={() => window.open(msg.content)} />
                  </div>
                )}
                {msg.type === 'file' && (
                  <a href={msg.content} className="file" target="_blank" rel="noopener noreferrer">
                    📄 {msg.filename || '文件'}
                  </a>
                )}
                {msg.type === 'system' && <div className="bubble system-bubble">{msg.content}</div>}
              </div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        {typingUser && <div className="typing">✍️ {typingUser} 正在输入...</div>}

        <div className="input-area">
          <div className="toolbar">
            <button onClick={() => fileInputRef.current?.click()}>📎</button>
            <button onClick={() => imageInputRef.current?.click()}>🖼️</button>
            <input
              ref={fileInputRef}
              type="file"
              hidden
              onChange={handleFileUpload}
            />
            <input
              ref={imageInputRef}
              type="file"
              hidden
              accept="image/*"
              onChange={handleImageUpload}
            />
          </div>
          <div className="input-row">
            <textarea
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="输入消息... (Ctrl+Enter 发送)"
              rows={1}
            />
            <button className="send" onClick={handleSend}>发送</button>
          </div>
        </div>
      </main>
    </div>
  )
}

export default App
