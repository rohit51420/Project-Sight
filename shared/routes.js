export const authModes=['login','register','forgot','reset'];

export const publicRoutes={
 product:'/product'
};

export const protectedRoutes={
 root:'/',
 tenders:'tenders',
 newTender:'tenders/new',
 editTender:'tenders/:id/edit',
 tenderDetail:'tenders/:id/:tab?',
 projects:'projects',
 projectDetail:'projects/:id',
 notifications:'notifications',
 activity:'activity',
 profile:'profile',
 settings:'settings',
 notFound:'*'
};
