// Frontend logic for the asker dashboard.
// Loads the logged-in asker's info and their past questions/answers.

async function loadAsker() {
  try {
    const response = await fetch('/api/asker/me');
    const data = await response.json();

    if (response.ok) {
      document.getElementById('viewNickname').textContent = data.nickname || 'Asker';
    } else {
      // Not logged in, redirect to login
      window.location.href = '/asker/login';
    }
  } catch (err) {
    console.error(err);
    window.location.href = '/asker/login';
  }
}

async function loadQuestions() {
  try {
    const response = await fetch('/api/asker/questions');
    const data = await response.json();

    if (!response.ok) {
      document.getElementById('questionsList').innerHTML =
        '<p style="color:red;">Failed to load questions.</p>';
      return;
    }

    const container = document.getElementById('questionsList');

    if (!data.questions || data.questions.length === 0) {
      container.innerHTML = '<p>You have not asked any questions yet.</p>';
      return;
    }

    const html = data.questions.map(q => {
      const answered = q.answer_text ? `
        <div class="answer">
          <strong>Answer:</strong> ${escapeHtml(q.answer_text)}<br>
          <em>Answered at: ${q.answered_at || '—'}</em>
        </div>
      ` : '<p style="color:#999;">No answer yet.</p>';

      const statusColor = q.status === 'answered' ? '#28a745' :
                         q.status === 'claimed' ? '#ffc107' :
                         q.status === 'closed' ? '#6c757d' : '#17a2b8';

      // Rating UI for answered questions
      let ratingHtml = '';
      if (q.answer_text) {
        ratingHtml = `
          <div style="margin-top:0.5rem; padding-top:0.5rem; border-top:1px solid #ddd;">
            <strong>Rate this answer:</strong>
            <button class="rateBtn" data-id="${q.id}" data-rating="up" style="background:#28a745; color:white; border:none; padding:0.3rem 0.8rem; border-radius:4px; cursor:pointer; font-size:0.85rem; margin-right:0.5rem;">👍</button>
            <button class="rateBtn" data-id="${q.id}" data-rating="down" style="background:#dc3545; color:white; border:none; padding:0.3rem 0.8rem; border-radius:4px; cursor:pointer; font-size:0.85rem;">👎</button>
            <span id="ratingResult-${q.id}" style="margin-left:0.5rem; font-size:0.85rem;"></span>
          </div>
        `;
      }

      return `
        <div class="question-card">
          <div class="question-header">
            <span class="status-badge" style="background:${statusColor}">${q.status}</span>
            <span class="category">${q.category} · ${q.age_group}</span>
            <span class="date">${new Date(q.created_at).toLocaleDateString()}</span>
          </div>
          <div class="question-text">${escapeHtml(q.question_text)}</div>
          ${answered}
          ${ratingHtml}
          <p class="token"><strong>Private link:</strong> <a href="/q/${q.token}" target="_blank">/q/${q.token}</a></p>
        </div>
      `;
    }).join('');

    container.innerHTML = html;

    // Attach rating handlers
    document.querySelectorAll('.rateBtn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const qId = parseInt(e.target.dataset.id, 10);
        const rating = e.target.dataset.rating;
        const resultSpan = document.getElementById('ratingResult-' + qId);

        try {
          const resp = await fetch(`/api/question/${qId}/rate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rating })
          });
          const data = await resp.json();

          if (resp.ok) {
            resultSpan.textContent = 'Saved! ' + (rating === 'up' ? '👍' : '👎');
            resultSpan.style.color = '#28a745';
            // Disable buttons after rating
            document.querySelectorAll(`button.rateBtn[data-id="${qId}"]`).forEach(b => b.disabled = true);
          } else {
            resultSpan.textContent = 'Error: ' + (data.error || 'failed');
            resultSpan.style.color = '#dc3545';
          }
        } catch (err) {
          resultSpan.textContent = 'Error: ' + err.message;
          resultSpan.style.color = '#dc3545';
        }
      });
    });
  } catch (err) {
    console.error(err);
    document.getElementById('questionsList').innerHTML =
      '<p style="color:red;">Error loading questions.</p>';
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
    await fetch('/api/asker/logout', { method: 'POST' });
  } catch (err) {
    console.error(err);
  }
  window.location.href = '/asker/login';
});

loadAsker();
loadQuestions();