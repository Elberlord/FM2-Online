/* Panel compacto: solo presenta los formularios que ya usa main.mjs. */
(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const drawer=$('account-drawer'), backdrop=$('account-backdrop'), openButton=$('open-account');
  const closeButton=$('close-account');
  let previousFocus=null;
  function selectTab(name){
    const isAccount=name==='account';
    $('drawer-account').hidden=!isAccount;
    $('drawer-saves').hidden=isAccount;
    for(const [id,selected] of [['tab-account',isAccount],['tab-saves',!isAccount]]){
      $(id).classList.toggle('selected',selected);
      $(id).setAttribute('aria-selected',String(selected));
    }
  }
  function openPanel(name='account'){
    previousFocus=document.activeElement;
    selectTab(name);
    drawer.hidden=false;backdrop.hidden=false;
    drawer.setAttribute('aria-hidden','false');
    closeButton.focus();
  }
  function closePanel(){
    drawer.hidden=true;backdrop.hidden=true;
    drawer.setAttribute('aria-hidden','true');
    previousFocus?.focus?.();
  }
  openButton.addEventListener('click',()=>openPanel('account'));
  closeButton.addEventListener('click',closePanel);
  backdrop.addEventListener('click',closePanel);
  $('tab-account').addEventListener('click',()=>selectTab('account'));
  $('tab-saves').addEventListener('click',()=>selectTab('saves'));
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!drawer.hidden){event.preventDefault();closePanel();}
  });
})();
