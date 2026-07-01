// Connection configurations
const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'
];
let currentBrokerIndex = 0;
let client = null;
let connectionTimeout = null;

// Generate or retrieve Client ID
let myClientId = localStorage.getItem('collabsync_client_id');
if (!myClientId) {
  myClientId = 'client_' + Math.random().toString(36).substring(2, 15);
  localStorage.setItem('collabsync_client_id', myClientId);
}

// UI Elements - Screens
const setupScreen = document.getElementById('setup-screen');
const chatScreen = document.getElementById('chat-screen');

// UI Elements - Setup Screen Inputs & Buttons
const nicknameInput = document.getElementById('nickname-input');
const roomCodeInput = document.getElementById('room-code-input');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');

// UI Elements - Chat Screen Info
const displayRoomCode = document.getElementById('display-room-code');
const displayNickname = document.getElementById('display-nickname');
const userCount = document.getElementById('user-count');
const usersInlineList = document.getElementById('users-inline-list');
const btnCopyLink = document.getElementById('btn-copy-link');
const btnLeave = document.getElementById('btn-leave');

// UI Elements - Chat Messages & Input
const chatMessagesContainer = document.querySelector('.chat-messages-container');
const chatMessages = document.getElementById('chat-messages');
const messageInput = document.getElementById('message-input');
const btnSend = document.getElementById('btn-send');

// Network Indicator Elements
const connText = document.getElementById('conn-text');

// Toast Element
const toast = document.getElementById('toast');

// Current Room & User State
let currentNickname = '';
let currentRoomCode = '';
let messagesList = [];
let activeUsers = {}; // clientId -> { nickname, lastSeen }
let heartbeatInterval = null;
let presenceCheckInterval = null;
let historyRequestTimer = null;

// Initialize
window.addEventListener('DOMContentLoaded', () => {
  // Restore nickname from local storage if available
  const savedNickname = localStorage.getItem('collabsync_nickname');
  if (savedNickname) {
    nicknameInput.value = savedNickname;
  }

  // Parse URL query parameter for prefilled room
  const urlParams = new URLSearchParams(window.location.search);
  const roomParam = urlParams.get('room') || urlParams.get('r');
  if (roomParam && /^\d{4}$/.test(roomParam)) {
    roomCodeInput.value = roomParam;
    showToast(`已預填房間代碼：${roomParam}`, 'success');
  }

  // Start connecting to MQTT broker
  connectToMQTT();
});

// Helper: Toast Notifications
function showToast(message, type = 'info') {
  toast.innerText = message;
  toast.className = `toast show ${type}`;
  
  setTimeout(() => {
    toast.className = 'toast';
  }, 3000);
}

// Get clean broker name for UI display
function getBrokerName(url) {
  if (url.includes('emqx')) return 'EMQX 雲端通道';
  if (url.includes('hivemq')) return 'HiveMQ 備用通道';
  return 'MQTT Broker';
}

// Get formatted timestamp (HH:MM:SS)
function getFormattedTime() {
  const now = new Date();
  return now.toTimeString().split(' ')[0];
}

// Topic helper
function getRoomTopic(roomCode) {
  return `collabsync/rooms/${roomCode}`;
}

// Connection Status Manager
function updateConnectionStatus(status, text) {
  // status parameter is kept for compatibility but no longer updates colored dot class
  connText.innerText = `[${text}]`;
}

// AES Cryptography Helpers
function encryptMessage(msgObj, key) {
  try {
    const rawStr = JSON.stringify(msgObj);
    return CryptoJS.AES.encrypt(rawStr, key).toString();
  } catch (e) {
    console.error('Encryption failed:', e);
    return null;
  }
}

function decryptMessage(encryptedStr, key) {
  try {
    const bytes = CryptoJS.AES.decrypt(encryptedStr, key);
    const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
    if (!decryptedStr) return null;
    return JSON.parse(decryptedStr);
  } catch (e) {
    return null; // Decryption failure
  }
}

// Main Connection Logic
function connectToMQTT() {
  const brokerUrl = BROKERS[currentBrokerIndex];
  updateConnectionStatus('warning', `正在連接傳輸通道...`);
  
  if (client) {
    try {
      client.end(true);
    } catch (e) {}
  }
  
  client = mqtt.connect(brokerUrl, {
    clientId: myClientId,
    clean: true,
    connectTimeout: 5000,
    reconnectPeriod: 5000
  });

  // Connection timeout checker
  if (connectionTimeout) clearTimeout(connectionTimeout);
  connectionTimeout = setTimeout(() => {
    if (!client || !client.connected) {
      console.warn(`Connecting to ${brokerUrl} timed out, trying next broker...`);
      tryNextBroker();
    }
  }, 7000);

  client.on('connect', () => {
    if (connectionTimeout) clearTimeout(connectionTimeout);
    updateConnectionStatus('success', `已連線到 ${getBrokerName(brokerUrl)}`);
    btnSend.disabled = false;
    
    // Re-subscribe if we were in a room when reconnected
    if (currentRoomCode) {
      const topic = getRoomTopic(currentRoomCode);
      client.subscribe(topic, (err) => {
        if (!err) {
          publishToRoom({
            type: 'join',
            sender: currentNickname,
            clientId: myClientId
          });
        }
      });
    }
  });

  client.on('offline', () => {
    updateConnectionStatus('warning', '傳輸通道離線，正在嘗試重連...');
    btnSend.disabled = true;
  });

  client.on('error', (err) => {
    console.error('MQTT error:', err);
    updateConnectionStatus('danger', '傳輸通道連線失敗');
    tryNextBroker();
  });

  client.on('message', (receivedTopic, msgBuffer) => {
    if (!currentRoomCode || receivedTopic !== getRoomTopic(currentRoomCode)) return;
    
    const encryptedStr = msgBuffer.toString();
    const payload = decryptMessage(encryptedStr, currentRoomCode);
    if (!payload) return; // Ignore if decryption fails (e.g. wrong key, garbage)

    handleIncomingPayload(payload);
  });
}

function tryNextBroker() {
  if (connectionTimeout) clearTimeout(connectionTimeout);
  currentBrokerIndex = (currentBrokerIndex + 1) % BROKERS.length;
  console.log(`Switching to broker: ${BROKERS[currentBrokerIndex]}`);
  connectToMQTT();
}

// Publish encrypted message to the current room
function publishToRoom(payloadObj) {
  if (!client || !client.connected || !currentRoomCode) return;
  
  const encryptedPayload = encryptMessage(payloadObj, currentRoomCode);
  if (encryptedPayload) {
    const topic = getRoomTopic(currentRoomCode);
    client.publish(topic, encryptedPayload, { qos: 0 });
  }
}

// Handle Incoming Payload
function handleIncomingPayload(payload) {
  const { type, sender, clientId, content, timestamp, id, targetId, payload: dataPayload } = payload;
  
  // Track active user heartbeat
  if (clientId) {
    activeUsers[clientId] = {
      nickname: sender,
      lastSeen: Date.now()
    };
    updateActiveUsersUI();
  }

  switch (type) {
    case 'chat':
      // Prevent duplicates
      if (!messagesList.some(m => m.id === id)) {
        const msgObj = { sender, content, timestamp, id };
        messagesList.push(msgObj);
        appendMessage(msgObj, clientId === myClientId);
      }
      break;

    case 'join':
      // Broadcast welcome and update list
      appendMessage({ content: `${sender} 加入了房間` });
      break;

    case 'leave':
      if (clientId) delete activeUsers[clientId];
      appendMessage({ content: `${sender} 離開了房間` });
      updateActiveUsersUI();
      break;

    case 'presence':
      // Heartbeat message, already handled by updating activeUsers
      break;

    case 'request_history':
      if (clientId === myClientId) return; // Ignore self
      
      // If we have messages, prepare to respond
      if (messagesList.length > 0) {
        // Wait a small random delay to avoid multiple clients replying at the same time
        const delay = 200 + Math.random() * 600;
        
        if (window.historyResponseTimeout) clearTimeout(window.historyResponseTimeout);
        
        window.historyResponseTimeout = setTimeout(() => {
          publishToRoom({
            type: 'history_response',
            sender: currentNickname,
            clientId: myClientId,
            targetId: clientId,
            payload: messagesList
          });
        }, delay);
      }
      break;

    case 'history_response':
      // If someone else answered the history request, cancel our pending response to avoid duplicate broadcasts
      if (window.historyResponseTimeout) {
        clearTimeout(window.historyResponseTimeout);
      }
      
      // If it is targeted to us and we are waiting for history
      if (targetId === myClientId && historyRequestTimer) {
        clearTimeout(historyRequestTimer);
        historyRequestTimer = null;
        
        // Clear screen and load messages
        chatMessages.innerHTML = '';
        messagesList = dataPayload || [];
        
        if (messagesList.length > 0) {
          messagesList.forEach(msg => {
            appendMessage(msg, msg.sender === currentNickname);
          });
        } else {
          appendMessage({ content: '已加入房間，可以開始對話了！' });
        }
        
        // Broadcast that we have joined successfully after history loaded
        publishToRoom({
          type: 'join',
          sender: currentNickname,
          clientId: myClientId
        });
      }
      break;
  }
}

// Auto-expand textarea height
messageInput.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = (this.scrollHeight) + 'px';
});

// Setup: Create New Room Action
btnCreateRoom.addEventListener('click', () => {
  const nickname = nicknameInput.value.trim();
  if (!nickname) {
    showToast('請先輸入您的名字！', 'error');
    nicknameInput.focus();
    return;
  }

  // Generate 4-digit room code
  const roomCode = Math.floor(1000 + Math.random() * 9000).toString();
  joinRoom(nickname, roomCode);
});

// Setup: Join Existing Room Action
btnJoinRoom.addEventListener('click', () => {
  const nickname = nicknameInput.value.trim();
  const roomCode = roomCodeInput.value.trim();

  if (!nickname) {
    showToast('請先輸入您的名字！', 'error');
    nicknameInput.focus();
    return;
  }

  if (!roomCode || roomCode.length !== 4 || !/^\d{4}$/.test(roomCode)) {
    showToast('請輸入 4 位數數字的房間代碼！', 'error');
    roomCodeInput.focus();
    return;
  }

  joinRoom(nickname, roomCode);
});

// Join Room handler
function joinRoom(nickname, roomCode) {
  if (!client || !client.connected) {
    showToast('傳輸通道未就緒，正在嘗試連線，請稍後...', 'error');
    connectToMQTT();
    return;
  }

  currentNickname = nickname;
  currentRoomCode = roomCode;
  messagesList = [];
  activeUsers = {};

  // Store nickname in localStorage
  localStorage.setItem('collabsync_nickname', nickname);

  // Subscribe to room topic
  const topic = getRoomTopic(roomCode);
  client.subscribe(topic, (err) => {
    if (err) {
      console.error('Subscription error:', err);
      showToast('訂閱房間通道失敗！', 'error');
      return;
    }

    // Switch screen view
    displayRoomCode.innerText = roomCode;
    displayNickname.innerText = nickname;
    chatMessages.innerHTML = '<div class="system-message font-monospace">連線中，正在同步歷史對話紀錄...</div>';
    
    setupScreen.classList.remove('active');
    chatScreen.classList.add('active');
    messageInput.focus();

    // Push room to URL query without page reload
    const newUrl = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    window.history.pushState({ path: newUrl }, '', newUrl);

    // Request message history from other peers
    publishToRoom({
      type: 'request_history',
      sender: nickname,
      clientId: myClientId
    });

    // Start 3-second history request timer. If nobody responds, we start fresh.
    if (historyRequestTimer) clearTimeout(historyRequestTimer);
    historyRequestTimer = setTimeout(() => {
      historyRequestTimer = null;
      chatMessages.innerHTML = '';
      appendMessage({ content: '未檢測到其他成員，已創建新房間。' });
      
      // Send join event
      publishToRoom({
        type: 'join',
        sender: currentNickname,
        clientId: myClientId
      });
    }, 3000);

    // Start heartbeat broadcast and offline timeout checkers
    startIntervals();
  });
}

// Start intervals for heartbeats and cleaning up offline users
function startIntervals() {
  stopIntervals();

  // Send presence heartbeat every 4 seconds
  heartbeatInterval = setInterval(() => {
    publishToRoom({
      type: 'presence',
      sender: currentNickname,
      clientId: myClientId
    });
  }, 4000);

  // Scan and clean users who haven't sent heartbeats in 9 seconds
  presenceCheckInterval = setInterval(() => {
    const now = Date.now();
    let updated = false;
    for (const cid in activeUsers) {
      if (cid !== myClientId && (now - activeUsers[cid].lastSeen > 9000)) {
        delete activeUsers[cid];
        updated = true;
      }
    }
    if (updated) {
      updateActiveUsersUI();
    }
  }, 1000);
}

// Stop intervals
function stopIntervals() {
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  if (presenceCheckInterval) clearInterval(presenceCheckInterval);
}

// Update Active Users Inline UI List
function updateActiveUsersUI() {
  // Always include ourselves
  activeUsers[myClientId] = {
    nickname: currentNickname,
    lastSeen: Date.now()
  };

  const usersArray = Object.keys(activeUsers).map(cid => {
    return {
      clientId: cid,
      nickname: activeUsers[cid].nickname
    };
  });

  userCount.innerText = usersArray.length;
  usersInlineList.innerHTML = '';
  
  usersArray.forEach(user => {
    const userSpan = document.createElement('span');
    userSpan.className = 'user-tag';
    userSpan.innerText = user.nickname;
    if (user.clientId === myClientId) {
      userSpan.classList.add('self');
      userSpan.innerText += ' (你)';
    }
    usersInlineList.appendChild(userSpan);
  });
}

// Send Message Action
function sendMessage() {
  const content = messageInput.value.trim();
  if (!content) return;

  const msgId = myClientId + '_' + Date.now();
  const time = getFormattedTime();

  publishToRoom({
    type: 'chat',
    sender: currentNickname,
    clientId: myClientId,
    content: content,
    timestamp: time,
    id: msgId
  });
  
  // Clear input textarea and reset height
  messageInput.value = '';
  messageInput.style.height = 'auto';
  messageInput.focus();
}

// Bind Send Events
btnSend.addEventListener('click', sendMessage);

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Leave Room Action
btnLeave.addEventListener('click', () => {
  stopIntervals();

  // Notify room peers about departure
  publishToRoom({
    type: 'leave',
    sender: currentNickname,
    clientId: myClientId
  });

  // Unsubscribe from room topic
  if (currentRoomCode) {
    const topic = getRoomTopic(currentRoomCode);
    client.unsubscribe(topic);
  }

  currentRoomCode = '';
  currentNickname = '';
  messagesList = [];
  activeUsers = {};
  
  // Clear room parameter in address bar without reloading
  const newUrl = window.location.origin + window.location.pathname;
  window.history.pushState({ path: newUrl }, '', newUrl);

  // Toggle screen views
  chatScreen.classList.remove('active');
  setupScreen.classList.add('active');
  chatMessages.innerHTML = '<div class="system-message">請先加入或創建群組...</div>';
});

// Copy Invite Link Action
btnCopyLink.addEventListener('click', () => {
  if (!currentRoomCode) return;
  
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${currentRoomCode}`;
  
  navigator.clipboard.writeText(inviteUrl)
    .then(() => {
      showToast('已複製邀請連結，發送給隊友即可直接加入！', 'success');
    })
    .catch((err) => {
      console.error(err);
      showToast('複製連結失敗，請手動複製瀏覽器網址。', 'error');
    });
});

// Render Message Card in HTML
function appendMessage(msg, isSelf = false) {
  const isSystem = !msg.sender;

  if (isSystem) {
    const sysDiv = document.createElement('div');
    sysDiv.className = 'system-message';
    sysDiv.innerText = msg.content;
    chatMessages.appendChild(sysDiv);
  } else {
    const msgRow = document.createElement('div');
    msgRow.className = `msg-row ${isSelf ? 'self' : ''}`;

    // Meta Header
    const msgMeta = document.createElement('div');
    msgMeta.className = 'msg-meta';

    const senderSpan = document.createElement('span');
    senderSpan.className = 'msg-sender';
    senderSpan.innerText = msg.sender;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'msg-timestamp';
    timeSpan.innerText = msg.timestamp;

    msgMeta.appendChild(senderSpan);
    msgMeta.appendChild(timeSpan);

    // Body & Copy Button Wrapper
    const bodyWrapper = document.createElement('div');
    bodyWrapper.className = 'msg-body-wrapper';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'msg-content';
    contentDiv.innerText = msg.content;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn-msg-copy';
    copyBtn.innerText = '複製';

    // Copy Single Message Content Action
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(msg.content)
        .then(() => {
          copyBtn.classList.add('copied');
          copyBtn.innerText = '已複製';
          setTimeout(() => {
            copyBtn.classList.remove('copied');
            copyBtn.innerText = '複製';
          }, 1500);
        })
        .catch(err => {
          console.error(err);
          showToast('複製失敗', 'error');
        });
    });

    bodyWrapper.appendChild(contentDiv);
    bodyWrapper.appendChild(copyBtn);

    msgRow.appendChild(msgMeta);
    msgRow.appendChild(bodyWrapper);
    chatMessages.appendChild(msgRow);
  }

  // Scroll to bottom
  chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
}
