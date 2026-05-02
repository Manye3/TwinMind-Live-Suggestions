const { handleGroqRequest } = require("../lib/groqProxy");

module.exports = function handler(req, res) {
  return handleGroqRequest(req, res);
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
