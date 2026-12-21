import * as service from "../services/audit.service.js";

export async function list(req, res, next) {
  try {
    const page = await service.listAudit({ limit: req.query.limit, startAfter: req.query.startAfter });
    res.set("Cache-Control", "no-store").json({ auditLog: page.items, nextCursor: page.nextCursor });
  } catch (err) {
    next(err);
  }
}

export async function verify(req, res, next) {
  try {
    const result = await service.verifyChain();
    res.set("Cache-Control", "no-store").json({ ...result, brokenAt: service.auditReference("entry", result.brokenAt) });
  } catch (err) {
    next(err);
  }
}