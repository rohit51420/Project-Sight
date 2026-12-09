
export function safeTestDatabaseUrl(value=''){
 if(!value)return '';

 let url;

 try{
  url=new URL(value);
 }catch{
  throw new Error('Invalid test database URL.');
 }

 if(
  url.protocol!=='mysql:'||
  url.hostname!=='127.0.0.1'||
  url.port!=='3307'||
  url.pathname!=='/projectsight_ps02_test'||
  url.username!=='projectsight_ps02'||
  !url.password||
  url.search||
  url.hash
 ){
  throw new Error(
   'MySQL tests require the authorized disposable PS-02 database.'
  );
 }

 return value;
}
