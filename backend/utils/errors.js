'use strict';

/** An error with an HTTP status and a stable machine-readable code. */
class FactoryError extends Error {
  constructor(code, message, httpStatus = 400) {
    super(message);
    this.name = 'FactoryError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

/** Thrown by a pipeline stage to mark the stage (and therefore the pipeline) as FAILED. */
class StageError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StageError';
    this.details = details;
  }
}

module.exports = { FactoryError, StageError };
