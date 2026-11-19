import {createRequire} from 'node:module';
import {extname} from 'node:path';
import multer from 'multer';
import mammoth from 'mammoth';
import WordExtractor from 'word-extractor';
import {fail} from './validation.js';
const require=createRequire(import.meta.url);
const parsePDF=require('pdf-parse/lib/pdf-parse.js');
export const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1,parts:4}});
const allowed={'.pdf':'application/pdf','.doc':'application/msword','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.txt':'text/plain'};
export function document(file){
 if(!file)fail(400,'Select a document.');
 const extension=extname(file.originalname).toLowerCase(),b=file.buffer;
 const signature={'.pdf':b.subarray(0,5).toString()==='%PDF-','.doc':b.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1','.docx':b.subarray(0,4).toString('hex')==='504b0304','.txt':!b.includes(0)&&!b.toString().includes('�')};
 if(!allowed[extension]||!signature[extension]||!b.length)fail(415,'Upload a valid PDF, DOC, DOCX or UTF-8 text document.');
 return {name:file.originalname.slice(0,250),type:allowed[extension],extension,size:b.length,status:'Uploaded',content:b.toString('base64')};
}
export async function extract(doc){
 const buffer=Buffer.from(doc.content,'base64');
 if(doc.extension==='.pdf')return (await parsePDF(buffer,{max:200})).text;
 if(doc.extension==='.docx')return (await mammoth.extractRawText({buffer})).value;
 if(doc.extension==='.doc')return (await new WordExtractor().extract(buffer)).getBody();
 return buffer.toString('utf8');
}
export function metadata({content,...doc}){return doc;}
