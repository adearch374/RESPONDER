// Stage 2: Connect the ask form to the backend API.
// When the asker submits, we save the question and show a private link.

const form = document.getElementById('askForm');
const messageBox = document.getElementById('message');

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const category = document.getElementById('category').value;
  const ageGroup = document.getElementById('age_group').value;
  const question = document.getElementById('question').value;

  messageBox.textContent = 'Submitting...';
  messageBox.style.color = '#555';

  try {
    const response = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: category,
        age_group: ageGroup,
        question: question,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Failed to submit question');
    }

    // Show the private link to the asker
    messageBox.innerHTML = `
      <p style="color:green;">Question submitted successfully!</p>
      <p>Your private link (save this to return later):</p>
      <input type="text" readonly value="${data.link}" style="width:100%; margin:8px 0;" onClick="this.select(); document.execCommand('copy');">
      <p style="font-size:0.9rem; color:#666;">Only people with this link can view this question and answer.</p>
    `;

    form.reset();
  } catch (err) {
    messageBox.textContent = 'Error: ' + err.message;
    messageBox.style.color = 'red';
  }
});
