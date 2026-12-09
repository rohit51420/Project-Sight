export const authModes=['login','register','forgot','reset'];

export const protectedRoutes={
 root:'/',
 tenders:'tenders',
 newTender:'tenders/new',
 editTender:'tenders/:id/edit',
 tenderDetail:'tenders/:id/:tab?',
 projects:'projects',
 projectDetail:'projects/:id',
 notifications:'notifications',
 profile:'profile',
 settings:'settings',
 notFound:'*'
};
