/**
 * Keep actionable request errors, but never reflect an unknown path or write
 * raw errors, request metadata or externally supplied IDs to the server log.
 */
export const notFound = (req, res) =>
  res.status(404).json({ message: "Route not found", requestId: req.id });

export function errorHandler(err, req, res, _next) {
  let status =
    Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  let message = err.message || "Request failed";

  if (err.type === "entity.parse.failed") {
    status = 400;
    message = "Invalid JSON body";
  } else if (err.type === "entity.too.large") {
    status = 413;
    message = "Request body is too large";
  } else if (err instanceof URIError) {
    status = 400;
    message = "Invalid request URL";
  } else if (err.name === "MulterError") {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message = status === 413 ? "Uploaded file is too large" : "Invalid upload";
  }

  if (status >= 500) {
    const log = { status };
    // The public error envelope keeps client correlation IDs for compatibility.
    // Only a locally generated ID may be included in the private server log.
    if (req.id && req.get("X-Request-Id") === undefined) log.requestId = req.id;
    console.error("OneMed API request failed.", log);
    message = "Internal Server Error";
  }

  if (res.headersSent) return res.destroy();
  return res.status(status).json({ message, requestId: req.id });
}
