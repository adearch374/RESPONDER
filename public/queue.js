// Stage 4: Responder queue page.
// Fetches open questions, displays them with Claim buttons,
// and polls for updates so new questions appear without refreshing.
// Claims lock a question for 20 minutes; expired claims auto-release.

let responderId = null;
let responderNickname = 'Responder_????';
let pollTimer = null;

async function init() {
  // Load logged-in responder info
  try {
    const meResp = await fetch('/api/responder/me');
    if (meResp.ok) {
      const me = await meResp.json();
      responderId = me.responderId;
      responderNickname = me.nickname;
      document.getElementById('viewNickname').textContent = responderNickname;
    } else {
      window.location.href = '/responder/login';
      return;
    }
  } catch (err) {
    window.location.href = '/responder/login';
    return;
  }

  // Logout button
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/responder/logout', { method: 'POST' });
    window.location.href = '/responder/login';
  });

  // Load my active claims
  await loadMyClaims();

  // Load queue
  await loadQueue();

  // Poll every 5 seconds for new questions and claim updates
  pollTimer = setInterval(async () => {
    await loadQueue();
    await loadMyClaims();
  }, 5000);
}

async function loadQueue() {
  try {
    const resp = await fetch('/api/responder/queue');
    const data = await resp.json();

    if (!resp.ok) {
      showError('Failed to load queue: ' + (data.error || 'unknown error'));
      return;
    }

    const list = document.getElementById('questionsList');
    const countBox = document.getElementById('queueCount');

    countBox.textContent = data.questions.length;

    if (data.questions.length === 0) {
      list.innerHTML = '<p style="color:#666;">No open questions right now. New questions appear here automatically.</p>';
      return;
    }

    list.innerHTML = '';
    for (const q of data.questions) {
      const card = document.createElement('div');
      card.className = 'question-card';
      card.innerHTML = `
        <div class="card-header">
          <span class="badge">${escapeHtml(q.category)}</span>
          <span class="badge">${q.age_group === 'under_18' ? 'Under 18' : '18+'}</span>
        </div>
        <div class="card-body">${escapeHtml(q.question_text)}</div>
        <div class="card-footer">
          <button class="claimBtn" data-id="${q.id}">Claim</button>
          <span class="submitted" style="font-size:0.85rem; color:#666; margin-left:auto;">Posted ${formatTime(q.created_at)}</span>
        </div>
      `;
      list.appendChild(card);
    }

    // Attach claim button handlers
    document.querySelectorAll('.claimBtn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const qId = parseInt(e.target.dataset.id, 10);
        await claimQuestion(qId);
      });
    });
  } catch (err) {
    showError('Error loading queue: ' + err.message);
  }
}

async function loadMyClaims() {
  try {
    const resp = await fetch('/api/responder/my-claims');
    const data = await resp.json();

    const box = document.getElementById('myClaims');
    if (data.claims && data.claims.length > 0) {
      box.textContent = `Your active claims: ${data.claims.length}`;
    } else {
      box.textContent = '';
    }
  } catch (err) {
    // Silent - claims are optional UI
  }
}

async function claimQuestion(questionId) {
  try {
    const btn = document.querySelector(`button.claimBtn[data-id="${questionId}"]`);
    if (btn) {
      btn.textContent = 'Claiming...';
      btn.disabled = true;
    }

    const resp = await fetch(`/api/claim/${questionId}`, {
      method: 'POST'
    });
    const data = await resp.json();

    if (!resp.ok) {
      throw new Error(data.error || 'Claim failed');
    }

    // Show success and remove from queue view
    alert('Claimed! You have 20 minutes to answer this question.');
    await loadQueue();
    await loadMyClaims();
  } catch (err) {
    showError('Claim failed: ' + err.message);
    const btn = document.querySelector(`button.claimBtn[data-id="${questionId}"]`);
    if (btn) {
      btn.textContent = 'Claim';
      btn.disabled = false;
    }
  }
}

function showError(msg) {
  const box = document.getElementById('error');
  box.textContent = msg;
  box.style.display = 'block';
  setTimeout(() => { box.style.display = 'none'; }, 5000);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatTime(isoString) {
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return isoString;
  }
}

// Start when page loads
init();

// Clean up poll interval on page unload
window.addEventListener('beforeunload', () => {
  if (pollTimer) clearInterval(pollTimer);
});