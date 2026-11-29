// Stage 5: Private question page for the asker.
// Reads the token from the URL (?token=...), fetches the question, and displays it.
// Supports: answer display, rating (thumbs up/down), and follow-up messaging.

const urlParams = new URLSearchParams(window.location.search);
const token = urlParams.get('token');

const loading = document.getElementById('loading');
const content = document.getElementById('content');
const errorBox = document.getElementById('error');
const authNotice = document.getElementById('authNotice');

let currentQuestion = null;
let isOwner = false;
let askerInfo = null;

async function checkAskerAuth() {
  try {
    const resp = await fetch('/api/asker/me');
    if (resp.ok) {
      askerInfo = await resp.json();
      return true;
    }
  } catch (e) {}
  return false;
}

async function init() {
  if (!token) {
    loading.style.display = 'none';
    errorBox.style.display = 'block';
    errorBox.textContent = 'No question token in the link.';
    return;
  }

  try {
    const resp = await fetch(`/api/question/${token}`);
    if (!resp.ok) throw new Error('Question not found');
    currentQuestion = await resp.json();

    isOwner = await checkAskerAuth() && askerInfo && askerInfo.askerId === currentQuestion.asker_id;

    loading.style.display = 'none';
    content.style.display = 'block';

    document.getElementById('viewCategory').textContent = currentQuestion.category;
    document.getElementById('viewAgeGroup').textContent = currentQuestion.age_group;
    document.getElementById('viewQuestion').textContent = currentQuestion.question_text;
    document.getElementById('viewStatus').textContent = currentQuestion.status;

    const tokenEl = document.getElementById('viewToken');
    if (tokenEl) {
      tokenEl.textContent = window.location.href;
    }

    const answerSection = document.getElementById('answerSection');
    if (currentQuestion.answer_text) {
      answerSection.style.display = 'block';
      document.getElementById('viewAnswer').textContent = currentQuestion.answer_text;
      if (currentQuestion.answered_at) {
        document.getElementById('viewAnsweredAt').textContent = 'Answered on ' + new Date(currentQuestion.answered_at).toLocaleString();
      }
      if (isOwner) {
        await loadRating();
        setupRatingHandlers();
      } else {
        document.getElementById('ratingSection').style.display = 'none';
      }
    } else {
      document.getElementById('viewAnswer').innerHTML = '<em>No answer yet. A responder will claim your question and reply here.</em>';
    }

    if (isOwner) {
      document.getElementById('messagingSection').style.display = 'block';
      await loadMessages();
      setupMessageHandlers();
    } else {
      authNotice.style.display = 'block';
    }

  } catch (err) {
    loading.style.display = 'none';
    errorBox.style.display = 'block';
    errorBox.textContent = err.message;
  }
}

// ---------- Rating ----------

async function loadRating() {
  try {
    const resp = await fetch(`/api/question/${currentQuestion.id}/rating`);
    const data = await resp.json();
    const userRatingEl = document.getElementById('userRating');
    if (data.rating) {
      userRatingEl.textContent = 'Your rating: ' + (data.rating === 'up' ? '👍 Helpful' : '👎 Not helpful');
    } else {
      userRatingEl.textContent = '';
    }
  } catch (e) {
    console.error('Failed to load rating', e);
  }
}

function setupRatingHandlers() {
  const rateUp = document.getElementById('rateUp');
  const rateDown = document.getElementById('rateDown');
  const ratingResult = document.getElementById('ratingResult');

  async function submitRating(ratingValue) {
    try {
      const resp = await fetch(`/api/question/${currentQuestion.id}/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: ratingValue })
      });
      const data = await resp.json();
      if (resp.ok) {
        ratingResult.textContent = 'Rating saved: ' + (ratingValue === 'up' ? '👍 Helpful' : '👎 Not helpful');
        ratingResult.style.color = '#28a745';
        await loadRating();
      } else {
        ratingResult.textContent = 'Error: ' + (data.error || 'failed');
        ratingResult.style.color = '#dc3545';
      }
    } catch (e) {
      ratingResult.textContent = 'Error: ' + e.message;
      ratingResult.style.color = '#dc3545';
    }
  }
  rateUp.addEventListener('click', () => submitRating('up'));
  rateDown.addEventListener('click', () => submitRating('down'));
}

// ---------- Messaging ----------

async function loadMessages() {
  try {
    const resp = await fetch(`/api/question/${currentQuestion.id}/messages`);
    const data = await resp.json();
    const list = document.getElementById('messagesList');
    const countEl = document.getElementById('messageCount');
    countEl.textContent = data.messages.length + ' message(s)';
    if (data.messages.length === 0) {
      list.innerHTML = '<p style="color:#666; font-style:italic;">No messages yet.</p>';
      return;
    }
    list.innerHTML = data.messages.map(m => {
      const isAsker = m.sender_type === 'asker';
      const label = isAsker ? 'You' : 'Responder';
      const align = isAsker ? 'text-right' : 'text-left';
      const bg = isAsker ? '#e3f2fd' : '#f1f1f1';
      return `
        <div style="margin-bottom:0.75rem; padding:0.5rem; background:${bg}; border-radius:4px; ${align};">
          <strong style="font-size:0.85rem;">${label}:</strong><br>
          ${escapeHtml(m.message_text)}<br>
          <span style="font-size:0.75rem; color:#666;">${new Date(m.created_at).toLocaleString()}</span>
        </div>
      `;
    }).join('');
    list.scrollTop = list.scrollHeight;
  } catch (e) {
    console.error('Failed to load messages', e);
  }
}

function setupMessageHandlers() {
  const form = document.getElementById('messageForm');
  const textarea = document.getElementById('messageText');
  const errorSpan = document.getElementById('messageError');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorSpan.textContent = '';
    const text = textarea.value.trim();
    if (!text) return;
    const sendBtn = document.getElementById('sendMessageBtn');
    const originalText = sendBtn.textContent;
    sendBtn.textContent = 'Sending...';
    sendBtn.disabled = true;
    try {
      const resp = await fetch(`/api/question/${currentQuestion.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender_type: 'asker', message_text: text })
      });
      if (resp.ok) {
        textarea.value = '';
        await loadMessages();
      } else {
        const data = await resp.json();
        errorSpan.textContent = data.error || 'Failed to send message';
      }
    } catch (err) {
      errorSpan.textContent = 'Error: ' + err.message;
    } finally {
      sendBtn.textContent = originalText;
      sendBtn.disabled = false;
    }
  });
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Start
init();

// Refresh messages every 10 seconds if messaging is active
setInterval(() => {
  if (isOwner && document.getElementById('messagingSection') && document.getElementById('messagingSection').style.display !== 'none') {
    loadMessages();
  }
}, 10000);
