// Stage 5: Responder dashboard.
// Loads the logged-in responder's info, shows active claims with answer forms.

async function loadResponder() {
  try {
    const response = await fetch('/api/responder/me');
    const data = await response.json();

    if (response.ok) {
      document.getElementById('viewNickname').textContent = data.nickname;
      await loadClaims();
    } else {
      window.location.href = '/responder/login';
    }
  } catch (err) {
    console.error(err);
    window.location.href = '/responder/login';
  }
}

async function loadClaims() {
  try {
    const response = await fetch('/api/responder/my-claims');
    const data = await response.json();

    const countEl = document.getElementById('claimsCount');
    const list = document.getElementById('claimsList');

    if (!data.claims || data.claims.length === 0) {
      countEl.textContent = 'No active claims.';
      list.innerHTML = '<p style="color:#666;">Claim questions from the queue to answer them here.</p>';
      return;
    }

    countEl.textContent = data.claims.length + ' active claim(s)';

    list.innerHTML = data.claims.map(claim => {
      const answered = claim.answer_text ? `
        <div style="margin-top:0.5rem; padding:0.5rem; background:#e8f5e9; border-radius:4px; font-size:0.9rem;">
          <strong>Your answer:</strong> ${escapeHtml(claim.answer_text)}<br>
          <em>Submitted at ${new Date(claim.expires_at).toLocaleString()}</em>
        </div>
      ` : `
        <form id="answerForm-${claim.question_id}" style="margin-top:0.5rem;">
          <textarea id="answerText-${claim.question_id}" rows="4" placeholder="Type your answer here..." required style="width:100%; padding:0.5rem; border:1px solid #ddd; border-radius:4px; box-sizing:border-box;"></textarea>
          <div style="margin-top:0.5rem;">
            <button type="submit" class="answerBtn" data-id="${claim.question_id}" style="background:#28a745; color:white; border:none; padding:0.5rem 1rem; border-radius:4px; cursor:pointer;">Submit Answer</button>
            <span id="answerError-${claim.question_id}" style="color:red; margin-left:0.5rem; font-size:0.85rem;"></span>
          </div>
        </form>
      `;

      const expiresAt = new Date(claim.expires_at);
      const now = new Date();
      const minutesLeft = Math.max(0, Math.ceil((expiresAt - now) / (1000 * 60)));

      return `
        <div class="question-card" style="margin-bottom:1rem;">
          <div class="card-header">
            <span class="badge">${escapeHtml(claim.category)}</span>
            <span style="font-size:0.85rem; color:#666;">${minutesLeft} min left</span>
          </div>
          <div class="card-body">${escapeHtml(claim.question_text)}</div>
          ${answered}
        </div>
      `;
    }).join('');

    // Attach answer form handlers
    data.claims.forEach(claim => {
      if (!claim.answer_text) {
        const form = document.getElementById('answerForm-' + claim.question_id);
        if (form) {
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const qId = claim.question_id;
            const textarea = document.getElementById('answerText-' + qId);
            const errorSpan = document.getElementById('answerError-' + qId);
            const btn = document.querySelector(`button[data-id="${qId}"]`);
            errorSpan.textContent = '';
            const text = textarea.value.trim();
            if (!text) return;

            const originalBtnText = btn.textContent;
            btn.textContent = 'Submitting...';
            btn.disabled = true;

            try {
              const resp = await fetch(`/api/claim/${qId}/answer`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ answer_text: text })
              });
              if (resp.ok) {
                location.reload();
              } else {
                const data = await resp.json();
                errorSpan.textContent = data.error || 'Failed to submit answer';
              }
            } catch (err) {
              errorSpan.textContent = 'Error: ' + err.message;
            } finally {
              btn.textContent = originalBtnText;
              btn.disabled = false;
            }
          });
        }
      }
    });
  } catch (err) {
    console.error(err);
    document.getElementById('claimsList').innerHTML = '<p style="color:red;">Failed to load claims.</p>';
  }
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

document.getElementById('logoutBtn').addEventListener('click', async () => {
  try {
    await fetch('/api/responder/logout', { method: 'POST' });
  } catch (err) {
    console.error(err);
  }
  window.location.href = '/responder/login';
});

loadResponder();