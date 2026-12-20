# Authorization Matrix

| Resource | Read | Create | Update/Delete | Enforcement |
|---|---|---|---|---|
| User/profile | Same account | Registration | Same account | Authenticated subject |
| Tender | Owner | Owner | Owner or archived by owner | `owned(db,'tenders',...)` |
| Tender documents | Owner | Owner tender | Owner document | Tender ownership chain |
| BOQ/compliance/risk | Owner tender | Owner tender | Owner parent | Parent ownership chain |
| Quotation/items | Owner tender | Owner tender | Owner tender | Tender and quotation chain |
| Project/tasks/milestones | Owner tender | Won tender owner | Owner project | Project/tender/user chain |
| Notifications | Owner | Derived | Owner notification state | User-scoped user ID |
| Sessions/resets | Owner session | Auth flow | Owner/session record | Server subject/session ID |

Cross-account synthetic account tests remain required. Resource IDs alone do not grant access.
