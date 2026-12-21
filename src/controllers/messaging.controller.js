import * as service from "../services/messaging.service.js";
import { auditRequest } from "../services/audit.service.js";

const send = (action, fn, status = 200) => async (req, res, next) => {
  try {
    const { auditPatientId, ...result } = await fn(req);
    await auditRequest(req, {
      action, resourceType: "conversation", resourceId: req.params.id || result.id,
      patientId: auditPatientId ?? result.patientId ?? (req.user.role === "patient" ? req.user.uid : null),
    });
    res.status(status).json(result);
  } catch (error) { next(error); }
};

export const listConversations = send("inbox_read", (req) => service.listConversations(req.user, req.query));
export const createConversation = send("conversation_opened", (req) => service.createConversation(req.body, req.user), 201);
export const listMessages = send("messages_read", (req) => service.listMessages(req.params.id, req.user, req.query.before));
export const sendMessage = send("message_sent", (req) => service.sendMessage(req.params.id, req.body, req.user), 201);
export const markRead = send("messages_seen", (req) => service.markRead(req.params.id, req.user, req.body?.lastId));
export const hideConversation = send("conversation_hidden", (req) => service.hideConversation(req.params.id, req.user));
