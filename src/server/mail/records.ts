import { z } from "zod";

/** Rows returned by the fixed mailbox RPCs. */
export const credentialList = z.array(
  z.object({
    mailboxId: z.string(),
    imapHost: z.string(),
    imapPort: z.number(),
    smtpHost: z.string().nullable().optional(),
    smtpPort: z
      .union([z.literal(465), z.literal(587)])
      .nullable()
      .optional(),
    username: z.string(),
    secret: z.string(),
  }),
);
/** Answer of `begin_mail_send`: a new reservation or what happened to an earlier one. */
export const beginResult = z.object({
  status: z.enum(["new", "sending", "sent", "failed", "uncertain", "limit"]),
  id: z.number().optional(),
  sameContent: z.boolean().optional(),
});
