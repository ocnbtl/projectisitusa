'use strict';

// Node's native decoder is sufficient for the Census importer's UTF-8 DBF fields.
exports.TextDecoder = require('node:util').TextDecoder;
