const { API } = require('../config/constants');

// Thin wrapper over Playwright's request context (baseURL comes from the config).
// Signed-in API calls come later, once the token scheme is confirmed with the devs.
class ApiClient {
  constructor(request) {
    this.request = request;
  }

  health() {
    return this.request.get(API.health);
  }
}

module.exports = { ApiClient };
