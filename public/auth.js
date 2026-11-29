// Stage 3: Frontend logic for responder sign-up and login.
// Handles form submission, talks to the /api/responder/* endpoints,
// and redirects to the dashboard on success.

const form = document.getElementById('signupForm') || document.getElementById('loginForm');
const messageBox = document.getElementById('message');

function showMessage(text, isError = false) {
  messageBox.textContent = text;
  messageBox.style.color = isError ? 'red' : 'green';
}

async function handleSubmit(event) {
  event.preventDefault();

  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const phone = document.getElementById('phone') ? document.getElementById('phone').value : '';

  const isSignup = !!document.getElementById('signupForm');
  const url = isSignup ? '/api/responder/signup' : '/api/responder/login';

  showMessage('Submitting...', false);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        password: password,
        phone: phone || undefined,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Request failed');
    }

    showMessage(data.message, false);

    // Redirect to dashboard after a short delay
    setTimeout(() => {
      window.location.href = '/responder/dashboard';
    }, 800);
  } catch (err) {
    showMessage('Error: ' + err.message, true);
  }
}

form.addEventListener('submit', handleSubmit);