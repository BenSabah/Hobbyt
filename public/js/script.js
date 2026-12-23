function parseDateValue(value) {
    if (!value) {
        return null;
    }
    const str = String(value).trim();
    const date = /^\d+$/.test(str) ? new Date(parseInt(str, 10)) : new Date(str);
    return !isNaN(date.getTime()) ? date : null;
}

function formatIsoToLocal(value) {
    const date = parseDateValue(value);
    return date ? date.toLocaleString() : 'Invalid Date';
}

function formatIsoToDatetimeLocal(value) {
    const date = parseDateValue(value);
    if (!date) {
        return '';
    }
    // Snap to 5-minute increments so step="300" inputs remain valid
    const snapped = new Date(Math.round(date.getTime() / 300000) * 300000);
    const pad = n => String(n).padStart(2, '0');
    return `${snapped.getFullYear()}-${pad(snapped.getMonth() + 1)}-${pad(snapped.getDate())}T${pad(snapped.getHours())}:${pad(snapped.getMinutes())}`;
}

function toUtcIsoString(datetimeLocalValue) {
    if (!datetimeLocalValue) {
        return null;
    }
    const date = new Date(datetimeLocalValue);
    return !isNaN(date.getTime()) && date.getTime() > 0 ? date.toISOString() : null;
}

function isValidHttpUrl(value) {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

function showStatusMessage(el, message, color) {
    el.textContent = message;
    el.style.color = color;
    el.style.visibility = 'visible';
}

function createEditInput(value, type = 'text') {
    const input = document.createElement('input');
    input.type = type;
    input.className = 'edit-input';
    if (type === 'datetime-local') {
        input.step = '300';
    }
    input.value = value;
    return input;
}

function createImagePreviewLink(url) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.className = 'mdl-button mdl-js-button mdl-button--icon mdl-button--colored img-preview-trigger';

    const icon = document.createElement('div');
    icon.className = 'material-icons md-dark';
    icon.textContent = 'image';

    const previewImg = document.createElement('img');
    previewImg.src = url;
    previewImg.className = 'hover-preview';
    previewImg.alt = 'Preview';

    anchor.appendChild(icon);
    anchor.appendChild(previewImg);
    return anchor;
}

if (typeof document !== 'undefined') {
document.addEventListener('DOMContentLoaded', () => {
    // Translate server UTC ISO 8601 timestamps into the user's browser locale/timezone
    document.querySelectorAll('.event-time').forEach(el => {
        const timestamp = el.getAttribute('data-time');
        if (timestamp) {
            el.textContent = formatIsoToLocal(timestamp);
        }
    });

    // Convert user's local datetime-local input to UTC ISO 8601 (Z) before submitting
    const createEventForm = document.getElementById('createEventForm');
    if (createEventForm) {
        const eventTimePicker = document.getElementById('eventTimePicker');
        const eventTimeIso = document.getElementById('eventTimeIso');

        const syncIsoTime = () => {
            if (eventTimePicker && eventTimeIso) {
                eventTimeIso.value = toUtcIsoString(eventTimePicker.value) || '';
            }
        };

        if (eventTimePicker) {
            eventTimePicker.addEventListener('change', syncIsoTime);
        }
        createEventForm.addEventListener('submit', (e) => {
            syncIsoTime();
            if (!eventTimeIso.value) {
                e.preventDefault();
                alert('Please select a valid event date and time.');
            }
        });
    }

    // Register button
    const registerBtn = document.getElementById('register');
    if (registerBtn) {
        registerBtn.addEventListener('click', async () => {
            const username = document.getElementById('username').value.trim();
            const password = document.getElementById('password').value;
            const errorEl = document.getElementById('loginErrorMessage');

            if (!username || !password) {
                showStatusMessage(errorEl, 'Username and password are required', '#ef4444');
                setTimeout(() => { errorEl.style.visibility = 'hidden'; }, 3000);
                return;
            }

            try {
                const response = await fetch('/register', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({username, password}),
                });
                const payload = await response.json().catch(() => ({}));
                if (response.ok) {
                    showStatusMessage(errorEl, 'You were successfully registered, please login', '#10b981');
                } else {
                    throw new Error(payload.error || 'User name already taken');
                }
            } catch (err) {
                showStatusMessage(errorEl, err.message, '#ef4444');
                setTimeout(() => { errorEl.style.visibility = 'hidden'; }, 3000);
            }
        });
    }

    // Login form
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('username').value.trim();
            const password = document.getElementById('password').value;
            const errorEl = document.getElementById('loginErrorMessage');

            try {
                const response = await fetch('/login', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({username, password}),
                });
                if (response.ok) {
                    window.location.replace('/events');
                } else {
                    const payload = await response.json().catch(() => ({}));
                    throw new Error(payload.error || 'Wrong user name or password');
                }
            } catch (err) {
                showStatusMessage(errorEl, err.message, '#ef4444');
                setTimeout(() => { errorEl.style.visibility = 'hidden'; }, 3000);
            }
        });
    }

    // Logout button
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await fetch('/logout', {method: 'POST'});
            } finally {
                window.location.replace('/');
            }
        });
    }

    // Inline Edit handler
    document.querySelectorAll('.edit-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const row = e.target.closest('tr');
            const timeCell = row.querySelector('.event-time');
            const currentIso = timeCell.getAttribute('data-time') || '';
            timeCell.replaceChildren(createEditInput(formatIsoToDatetimeLocal(currentIso), 'datetime-local'));

            row.querySelectorAll('.editable').forEach(cell => {
                const val = cell.textContent;
                cell.replaceChildren(createEditInput(val));
            });

            const imgCell = row.querySelector('.img-cell');
            const imgVal = imgCell.querySelector('a').getAttribute('href') || '';
            imgCell.replaceChildren(createEditInput(imgVal));

            btn.style.display = 'none';
            row.querySelector('.save-btn').style.display = 'inline-block';
        });
    });

    // Inline Save handler
    document.querySelectorAll('.save-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const row = e.target.closest('tr');
            const id = row.getAttribute('data-id');
            const updatedEvent = {id};

            const timeCell = row.querySelector('.event-time');
            const timePickerVal = timeCell.querySelector('input').value;
            const isoTime = toUtcIsoString(timePickerVal);
            if (!isoTime) {
                alert('Please select a valid event date and time.');
                return;
            }
            updatedEvent.time = isoTime;

            for (const cell of row.querySelectorAll('.editable')) {
                const field = cell.getAttribute('data-field');
                const val = cell.querySelector('input').value.trim();
                if (!val) {
                    alert(`Please enter a value for ${field}.`);
                    return;
                }
                updatedEvent[field] = val;
            }

            const imgCell = row.querySelector('.img-cell');
            const imgVal = imgCell.querySelector('input').value.trim();
            if (!isValidHttpUrl(imgVal)) {
                alert('Please enter a valid http:// or https:// image URL.');
                return;
            }
            updatedEvent.img = imgVal;

            try {
                const response = await fetch('/item/', {
                    method: 'PUT',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(updatedEvent),
                });

                if (!response.ok) {
                    const payload = await response.json().catch(() => ({}));
                    throw new Error(payload.error || 'Failed to update event');
                }

                timeCell.setAttribute('data-time', isoTime);
                timeCell.textContent = formatIsoToLocal(isoTime);

                row.querySelectorAll('.editable').forEach(cell => {
                    const field = cell.getAttribute('data-field');
                    cell.textContent = updatedEvent[field];
                });
                imgCell.replaceChildren(createImagePreviewLink(imgVal));

                // Keep the gallery card in sync without reloading
                const galleryCard = document.querySelector(`.gallery[data-id="${CSS.escape(id)}"]`);
                if (galleryCard) {
                    const galleryLink = galleryCard.querySelector('a');
                    const galleryImg = galleryCard.querySelector('img');
                    const galleryDesc = galleryCard.querySelector('.eventDescription');
                    if (galleryLink) galleryLink.href = imgVal;
                    if (galleryImg) galleryImg.src = imgVal;
                    if (galleryDesc) galleryDesc.textContent = updatedEvent.name;
                }

                row.querySelector('.edit-btn').style.display = 'inline-block';
                btn.style.display = 'none';
            } catch (err) {
                console.error('Update failed', err);
                alert(err.message);
            }
        });
    });

    // Delete handler
    document.querySelectorAll('.delete').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.target.id;
            try {
                const response = await fetch(`/item/${encodeURIComponent(id)}`, {method: 'DELETE'});
                if (!response.ok) {
                    const payload = await response.json().catch(() => ({}));
                    throw new Error(payload.error || 'Failed to delete event');
                }
                window.location.reload();
            } catch (err) {
                console.error('Delete failed', err);
                alert(err.message);
            }
        });
    });
});
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        parseDateValue,
        formatIsoToLocal,
        formatIsoToDatetimeLocal,
        toUtcIsoString,
        isValidHttpUrl,
    };
}
