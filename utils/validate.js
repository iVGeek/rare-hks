const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanString(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isValidEmail(value) {
  return EMAIL_RE.test(String(value || ''));
}

export function validateShipping(input = {}) {
  const value = {
    name: cleanString(input.name, 120),
    email: cleanString(input.email, 180),
    phone: cleanString(input.phone, 40),
    address: cleanString(input.address, 300),
    city: cleanString(input.city, 120),
    country: cleanString(input.country, 80) || 'Kenya',
    postalCode: cleanString(input.postalCode, 30),
    notes: cleanString(input.notes, 1000),
  };

  const errors = [];
  if (!value.name) errors.push('Name is required');
  if (!isValidEmail(value.email)) errors.push('A valid email is required');
  if (!value.phone) errors.push('Phone is required');
  if (!value.address) errors.push('Address is required');
  if (!value.city) errors.push('City is required');

  return { valid: errors.length === 0, errors, value };
}

export function validateContact(input = {}) {
  const value = {
    name: cleanString(input.name, 120),
    email: cleanString(input.email, 180),
    message: cleanString(input.message, 4000),
  };

  const errors = [];
  if (!value.name) errors.push('Name is required');
  if (!isValidEmail(value.email)) errors.push('A valid email is required');
  if (!value.message) errors.push('Message is required');

  return { valid: errors.length === 0, errors, value };
}
