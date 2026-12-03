/** Error thrown by providers. `category` is a short, safe label saved in email_logs. */
class ProviderError extends Error {
  constructor(category, message) {
    super(message);
    this.category = category;
  }
}
module.exports = { ProviderError };
