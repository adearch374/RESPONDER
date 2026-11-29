// Frontend logic for asker sign-up and login.
// Handles form submission, talks to the /api/asker/* endpoints,
// and redirects to the dashboard on success.

const form = document.getElementById('askerSignupForm') || document.getElementById('askerLoginForm');
const messageBox = document.getElementById('message');

function showMessage(text, isError = false) {
  messageBox.textContent = text;
  messageBox.style.color = isError ? 'red' : 'green';
}

async function handleSubmit(event) {
  event.preventDefault();

  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const nickname = document.getElementById('nickname') ? document.getElementById('nickname').value : '';

  const isSignup = !!document.getElementById('askerSignupForm');
  const url = isSignup ? '/api/asker/signup' : '/api/asker/login';

  showMessage('Submitting...', false);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        password: password,
        nickname: nickname || undefined,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Request failed');
    }

    showMessage(data.message, false);

    // Redirect to dashboard after a short delay
    setTimeout(() => {
      window.location.href = '/asker/dashboard';
    }, 800);
  } catch (err) {
    showMessage('Error: ' + err.message, true);
  }
}

form.addEventListener('submit', handleSubmit);