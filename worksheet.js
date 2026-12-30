'use strict';
// A small, dependency-free OOXML writer. ZIP entries use the standard stored method.
function zipStore(files){
 const enc=new TextEncoder(),parts=[],central=[];let offset=0;
 const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0}
 const crc=buf=>{let c=0xffffffff;for(const b of buf)c=table[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0};
 const pack=(size,fn)=>{const b=new Uint8Array(size);fn(new DataView(b.buffer));return b};
 for(const [name,text]of Object.entries(files)){
  const filename=enc.encode(name),body=enc.encode(text),hash=crc(body);
  const local=pack(30,v=>{v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint32(14,hash,true);v.setUint32(18,body.length,true);v.setUint32(22,body.length,true);v.setUint16(26,filename.length,true)});
  const cd=pack(46,v=>{v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x0800,true);v.setUint32(16,hash,true);v.setUint32(20,body.length,true);v.setUint32(24,body.length,true);v.setUint16(28,filename.length,true);v.setUint32(42,offset,true)});
  parts.push(local,filename,body);central.push(cd,filename);offset+=local.length+filename.length+body.length;
 }
 const cdSize=central.reduce((s,b)=>s+b.length,0),end=pack(22,v=>{v.setUint32(0,0x06054b50,true);v.setUint16(8,Object.keys(files).length,true);v.setUint16(10,Object.keys(files).length,true);v.setUint32(12,cdSize,true);v.setUint32(16,offset,true)});
 const all=[...parts,...central,end],out=new Uint8Array(all.reduce((s,b)=>s+b.length,0));let at=0;for(const b of all){out.set(b,at);at+=b.length}return out;
}
function makeWorksheet({lesson,questions,type}){
 const x=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const run=(text,size=28,bold=false)=>`<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="標楷體"/><w:sz w:val="${size}"/>${bold?'<w:b/>':''}</w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
 const p=(text,size=28,bold=false,align='left')=>`<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:after="100" w:line="360" w:lineRule="auto"/></w:pPr>${run(text,size,bold)}</w:p>`;
 const br='<PAGEBREAK/>';
 const table=(rows,widths,header=false,height=0)=>`<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(s=>`<w:${s} w:val="single" w:sz="6" w:color="000000"/>`).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(n=>`<w:gridCol w:w="${n}"/>`).join('')}</w:tblGrid>${rows.map((row,i)=>`<w:tr><w:trPr><w:cantSplit/>${header&&i===0?'<w:tblHeader/>':''}${height?`<w:trHeight w:val="${height}" w:hRule="atLeast"/>`:''}</w:trPr>${row.map((t,j)=>`<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${p(t,header?22:28,header&&i===0,header&&i===0?'center':'left').replace('w:after="100"','w:after="0"')}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`;
 const hintText=q=>q.hints.map(h=>`${({bopomofo:'注音',radical:'部首',strokes:'筆畫',component:'部件'})[h.type]}：${h.value}${h.type==='strokes'?' 畫':''}`).join('　');
 let body=p('找字高手｜'+(type==='choice'?'選擇題':'手寫')+'學習單',40,true,'center')+p(`${lesson.year||115} 學年度${lesson.semester===2?'下':'上'}學期　${lesson.publisher}版　${['','一','二','三','四','五','六'][lesson.grade]}年級`,26,false,'center')+p(`第 ${lesson.number} 課　${lesson.title}`,32,true,'center')+p('班級：____________　姓名：____________　日期：____________',24)+p(type==='choice'?'請看線索，圈出正確的國字。':'請看線索，在方格寫出正確的國字。',26);
 const perPage=type==='choice'?5:4;
 questions.forEach((q,i)=>{
  if(i>0&&i%perPage===0)body+=br+p(`找字高手｜第 ${lesson.number} 課　${lesson.title}（續）`,30,true);
  body+=p(`${i+1}.　${hintText(q)}`,25,true);
  body+=type==='choice'?table([q.choices.map((c,n)=>`${String.fromCharCode(65+n)}　${c.char}`)],q.choices.map(()=>Math.floor(9026/q.choices.length)),false,520):table([['','','','']],[2256,2256,2256,2258],false,850);
  body+=p(' ',16);
 });
 body+=br+p('教師答案與讀音對照',36,true,'center')+p(`${lesson.publisher}版　第 ${lesson.number} 課　${lesson.title}`,28,true);
 const answerRows=questions.map((q,i)=>[String(i+1),type==='choice'?`${String.fromCharCode(65+q.choices.findIndex(c=>c.char===q.item.char))}　${q.item.char}`:q.item.char,q.item.bopomofo||q.item.readings.join('／')||'待補']);
 body+=p('多音字如列有多個音，請依課文語境確認。部件為教師自訂教學提示。',20);
 body+=table([['題號','答案','注音'],...answerRows],[1000,2000,6026],true);
 body+=br+p('資料來源與使用說明',34,true)+p('教材：國語生字。',22)+p('字音、部首及筆畫：中華民國教育部（Ministry of Education, R.O.C.）。《國語小字典》（版本編號：2019_20260929），網址：https://dict.mini.moe.edu.tw/ 。缺字補充參考教育百科之教育部辭典；教師選音及自訂部件另行標示。',22)+p('以下保留《國語小字典》公眾授權使用說明原文：',22,true);
 const license=[
 '一、授權方式及範圍',
 '(一) 教育部《國語小字典》係受國際著作權公約與中華民國著作權法保護之著作。',
 '(二) 教育部《國語小字典》採用「創用 CC－姓名標示－禁止改作 臺灣 3.0 版授權條款」釋出。此授權條款的內容詳見網址：http://creativecommons.org/licenses/by-nd/3.0/tw/legalcode',
 '(三) 「姓名標示」部分請標示如下：中華民國教育部（Ministry of Education, R.O.C.）。《國語小字典》（版本編號：2019_20260929）網址：http://dict.mini.moe.edu.tw/',
 '(四) 額外授權聲明：依本著作權利人中華民國教育部（Ministry of Education, R.O.C.）之聲明，任何使用者皆得依照「創用 CC－姓名標示－禁止改作 臺灣 3.0 版授權條款」的規定，使用《國語小字典》之資料與素材。使用者對於《國語小字典》個別條目的詞目、部首、筆畫、字形、音讀及釋義等內容不得為任何修改，或轉為簡化字。惟依教育部所提供對照表內容作字碼改換，或不涉及更改《國語小字典》個別條目所有內容之調整行為，可不被認定構成上述禁止修改條款之拘束範圍。',
 '二、使用者承諾事項',
 '使用者利用教育部公眾授權之《國語小字典》資料與素材，無論再散布與否，都必須完整保留本使用說明，並確認資料版本訊息；如發現原始內容錯誤或遺漏，應同意無償提供完整資訊予教育部於研究及修訂之參考。',
 '三、停止提供',
 '其有下列情形之一者，教育部得隨時停止提供《國語小字典》資料與素材，民眾不得向教育部請求任何賠償或補償，教育部亦不負任何賠償或補償之責任：',
 '(一) 因政策變更或其他正當事由，致教育部認為繼續提供資料供民眾使用，已不符合公共利益之要求。',
 '(二) 教育部公開之資料與素材有侵害第三人智慧財產權、隱私權或其他權利之疑慮。'
 ];body+=license.map(t=>p(t,18).replace('w:after="100"','w:after="40"')).join('');
 if(questions.some(q=>q.item.source==='moe-concised-bulk'))body+=br+p('國語辭典簡編本公眾授權使用說明',30,true)+p('中華民國教育部（Ministry of Education, R.O.C.）。《國語辭典簡編本》（版本編號：2014_20260929），網址：http://dict.concised.moe.edu.tw/ 。',20)+license.map(t=>p(t.replaceAll('《國語小字典》','《國語辭典簡編本》').replaceAll('2019_20260929','2014_20260929').replaceAll('http://dict.mini.moe.edu.tw/','http://dict.concised.moe.edu.tw/'),18).replace('w:after="100"','w:after="40"')).join('');
 body=body.replaceAll('<PAGEBREAK/><w:p><w:pPr>','<w:p><w:pPr><w:pageBreakBefore/>');
 const ns='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
 const xml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/></w:sectPr></w:body></w:document>`;
 return zipStore({'[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
 '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
 'word/document.xml':xml,'word/_rels/document.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>',
 'word/footer1.xml':`<?xml version="1.0" encoding="UTF-8"?><w:ftr ${ns}><w:p><w:pPr><w:jc w:val="right"/></w:pPr>${run('特工365｜',18)}<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`});
}
