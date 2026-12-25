import { Router } from 'express';
import { withTransaction } from '../db/pool.js';
import { upsertUserFromAuth } from '../db/users.js';
import { notifyFamilyCaregivers } from '../utils/notify.js';
import { sendInvitationEmail } from '../utils/mailer.js';
import { validateBody, validateParams, required, string, positiveInt } from '../middleware/validate.js';
import { requireRole } from '../middleware/rbac.js';
import path from 'node:path';
import { inviteLinksRouter } from './inviteLinks.js';
import * as familyService from '../services/familyService.js';
import * as memberService from '../services/memberService.js';
import { getFamilyEntitlements } from '../services/entitlementService.js';
import { assertActiveMember } from '../db/users.js';
import { sendServiceError, serviceError, sendError } from '../utils/httpError.js';
import {
  UPLOADS_ROOT,
  avatarUploadMiddleware,
  sniffImageType,
  saveAvatar,
  removeFamilyUploads,
  removeActorUploads,
} from '../utils/uploads.js';

export const familiesRouter = Router();

familiesRouter.get('/', async (req, res) => {
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return familyService.listFamilies(client, user.id);
    });
    return res.json(result.data);
  } catch {
    return sendError(res, 500, 'internal', 'Failed to load families.');
  }
});

familiesRouter.get('/:familyId/budget', async (req, res) => {
  const familyId = Number(req.params.familyId);
  if (!familyId) return sendError(res, 400, 'familyIdInvalid', 'Invalid familyId.');
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return familyService.getFamilyBudget(client, user.id, familyId);
    });
    if (result.error) return sendServiceError(res, result.error);
    return res.json(result.data);
  } catch (err) {
    console.error('Failed to get family budget:', err);
    return sendError(res, 500, 'internal', 'Failed to fetch family budget.');
  }
});

// What the family may do under its plan (docs/admin-family-management-plan.md
// Phase 4). Clients read entitlements HERE, never from a store SDK — that is
// what makes one caregiver's purchase apply to every member on any platform.
familiesRouter.get('/:familyId/entitlements', validateParams('familyId'), async (req, res) => {
  const familyId = Number(req.params.familyId);
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      if (!await assertActiveMember(client, familyId, user.id)) {
        return serviceError(403, 'familyNotMember', 'Not a family member.');
      }
      return { data: await getFamilyEntitlements(client, familyId) };
    });
    if (result.error) return sendServiceError(res, result.error);
    return res.json(result.data);
  } catch (err) {
    console.error('Failed to fetch entitlements:', err);
    return sendError(res, 500, 'internal', 'Failed to fetch entitlements.');
  }
});

familiesRouter.post('/', validateBody({
  name: [required(), string(1, 100)],
  mainCaretakerName: [string(1, 100)],
  alias: [string(1, 50)],
}), async (req, res) => {
  const { name, mainCaretakerName, caretakers, objectsOfCare, alias, starterTasks } = req.body;
  if (!name || typeof name !== 'string') return sendError(res, 400, 'familyNameRequired', 'name is required.', { field: 'name' });
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return familyService.createFamily(client, user, { name, mainCaretakerName, alias, caretakers, objectsOfCare, starterTasks });
    });
    if (result.error) return sendServiceError(res, result.error);
    return res.status(201).json({ family: result.data });
  } catch (err) {
    console.error(err);
    return sendError(res, 500, 'internal', 'Failed to create family.');
  }
});

familiesRouter.post('/join-request', validateBody({
  familyId: [required(), positiveInt()],
  alias: [string(1, 50)],
}), async (req, res) => {
  if (req.auth.emailVerified !== true) {
    return sendError(
      res,
      403,
      'emailNotVerified',
      'Confirm your email address first. Open the link we sent you, then try again.'
    );
  }
  const { familyId, alias } = req.body;
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return memberService.joinByInvitation(client, user, { familyId, alias });
    });
    if (result.error) return sendServiceError(res, result.error);
    notifyFamilyCaregivers(result.familyId, result.userId, {
      key: 'invitationAccepted',
      params: { name: result.displayName },
      url: '/dashboard',
      prefKey: 'family_events',
    });
    return res.status(200).json(result.data);
  } catch (err) {
    console.error(err);
    return sendError(res, 500, 'internal', 'Failed to accept invitation.');
  }
});

familiesRouter.post('/join-by-token', validateBody({
  token: [required(), string(1, 500)],
  alias: [string(1, 50)],
}), async (req, res) => {
  const { token, alias } = req.body;
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return memberService.joinByToken(client, user, { token, alias });
    });
    if (result.error) return sendServiceError(res, result.error);
    notifyFamilyCaregivers(result.familyId, result.userId, {
      key: 'memberJoinedByLink',
      params: { name: result.displayName },
      url: '/dashboard',
      prefKey: 'family_events',
    });
    return res.json(result.data);
  } catch (err) {
    console.error(err);
    return sendError(res, 500, 'internal', 'Failed to join family.');
  }
});

familiesRouter.patch('/:familyId/members/:userId/role',
  validateParams('familyId', 'userId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const userId = Number(req.params.userId);
    const { role } = req.body;
    if (!['caregiver', 'member'].includes(role)) return sendError(res, 400, 'memberRoleInvalid', 'Invalid role.');
    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        return memberService.updateMemberRole(client, familyId, userId, role);
      });
      if (result.error) return sendServiceError(res, result.error);
      return res.json(result.data);
    } catch {
      return sendError(res, 500, 'internal', 'Failed to update role.');
    }
  });

familiesRouter.post('/:familyId/members/:userId/approve',
  validateParams('familyId', 'userId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const userId = Number(req.params.userId);
    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        return memberService.approveMember(client, familyId, userId);
      });
      if (result.error) return sendServiceError(res, result.error);
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to approve member.');
    }
  });

familiesRouter.post('/:familyId/actors',
  validateParams('familyId'),
  validateBody({ name: [required(), string(1, 100)] }),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const { name, actorType, careTime } = req.body;
    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        return memberService.addActor(client, familyId, { name, actorType, careTime });
      });
      if (result.error) return sendServiceError(res, result.error);
      return res.status(201).json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to add object of care.');
    }
  });

familiesRouter.delete('/:familyId/actors/:actorId',
  validateParams('familyId', 'actorId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const actorId = Number(req.params.actorId);
    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        return memberService.removeActor(client, familyId, actorId);
      });
      if (result.error) return sendServiceError(res, result.error);
      await removeActorUploads(familyId, actorId);
      return res.json({ message: 'Pet removed successfully.' });
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to remove pet.');
    }
  });

familiesRouter.post('/:familyId/actors/:actorId/avatar',
  validateParams('familyId', 'actorId'),
  requireRole('caregiver', r => r.params.familyId),
  avatarUploadMiddleware(),
  async (req, res) => {
    if (!req.file) return sendError(res, 400, 'fileNoAvatar', 'No avatar image uploaded.');

    const ext = sniffImageType(req.file.buffer);
    if (!ext) {
      return sendError(res, 400, 'fileInvalidType', 'Only JPEG, PNG, and WebP images are allowed.');
    }

    const familyId = Number(req.params.familyId);
    const actorId = Number(req.params.actorId);
    const dir = path.join(UPLOADS_ROOT, 'families', String(familyId), 'actors', String(actorId));
    const avatarUrl = `/uploads/families/${familyId}/actors/${actorId}/avatar.${ext}`;

    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        const updated = await memberService.updateActorAvatar(client, familyId, actorId, avatarUrl);
        if (updated.error) return updated;
        await saveAvatar(dir, req.file.buffer, ext);
        return updated;
      });
      if (result.error) return sendServiceError(res, result.error);
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to upload actor avatar.');
    }
  });

familiesRouter.get('/:familyId/invitations', validateParams('familyId'), async (req, res) => {
  const familyId = Number(req.params.familyId);
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return memberService.listInvitations(client, user.id, familyId);
    });
    if (result.error) return sendServiceError(res, result.error);
    return res.json(result.data);
  } catch (err) {
    console.error(err);
    return sendError(res, 500, 'internal', 'Failed to fetch invitations.');
  }
});

familiesRouter.get('/:familyId/members', validateParams('familyId'), async (req, res) => {
  const familyId = Number(req.params.familyId);
  try {
    const result = await withTransaction(async (client) => {
      const user = await upsertUserFromAuth(client, req.auth);
      return memberService.listMembers(client, user.id, familyId);
    });
    if (result.error) return sendServiceError(res, result.error);
    return res.json(result.data);
  } catch (err) {
    console.error(err);
    return sendError(res, 500, 'internal', 'Failed to fetch members.');
  }
});

familiesRouter.post('/:familyId/invitations',
  validateParams('familyId'),
  validateBody({ email: [required(), string(1, 255)] }),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const { email, name } = req.body;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendError(res, 400, 'invitationEmailInvalid', 'Invalid email address.');
    }
    try {
      const result = await withTransaction(async (client) => {
        const user = await upsertUserFromAuth(client, req.auth);
        const created = await memberService.createInvitation(client, user, familyId, { email, name });
        return { ...created, inviterLanguage: user.language };
      });
      if (result.error) return sendServiceError(res, result.error);
      sendInvitationEmail({
        toEmail: result.data.invitation.email,
        toName: result.data.invitation.name,
        inviterName: result.data.inviterName,
        familyName: result.data.familyName,
        language: result.inviterLanguage,
      }).catch(err => console.error('sendInvitationEmail error:', err));
      return res.status(201).json({ invitation: result.data.invitation });
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to create invitation.');
    }
  });

familiesRouter.delete('/:familyId',
  validateParams('familyId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    try {
      const result = await withTransaction(async (client) => {
        const user = await upsertUserFromAuth(client, req.auth);
        return familyService.deleteFamily(client, user, familyId);
      });
      if (result.error) return sendServiceError(res, result.error);
      if (result.data.deleted) {
        await removeFamilyUploads(familyId);
      }
      if (result.data.pendingApproval) {
        notifyFamilyCaregivers(result.familyId, result.requesterId, {
          key: 'familyDeletionRequested',
          url: '/dashboard',
          prefKey: 'family_events',
        });
      }
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to delete family.');
    }
  });

familiesRouter.get('/:familyId/deletion-requests',
  validateParams('familyId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    try {
      const result = await withTransaction(async (client) => {
        await upsertUserFromAuth(client, req.auth);
        return familyService.getDeletionRequests(client, familyId);
      });
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to fetch deletion requests.');
    }
  });

familiesRouter.post('/:familyId/deletion-requests/:requestId/approve',
  validateParams('familyId', 'requestId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const requestId = Number(req.params.requestId);
    try {
      const result = await withTransaction(async (client) => {
        const user = await upsertUserFromAuth(client, req.auth);
        return familyService.approveDeletion(client, user.id, familyId, requestId);
      });
      if (result.error) return sendServiceError(res, result.error);
      if (result.data.deleted) {
        await removeFamilyUploads(familyId);
      }
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to approve deletion.');
    }
  });

familiesRouter.post('/:familyId/deletion-requests/:requestId/reject',
  validateParams('familyId', 'requestId'),
  requireRole('caregiver', r => r.params.familyId),
  async (req, res) => {
    const familyId = Number(req.params.familyId);
    const requestId = Number(req.params.requestId);
    try {
      const result = await withTransaction(async (client) => {
        const user = await upsertUserFromAuth(client, req.auth);
        return familyService.rejectDeletion(client, user.id, familyId, requestId);
      });
      if (result.error) return sendServiceError(res, result.error);
      return res.json(result.data);
    } catch (err) {
      console.error(err);
      return sendError(res, 500, 'internal', 'Failed to reject deletion.');
    }
  });

familiesRouter.use(inviteLinksRouter);
