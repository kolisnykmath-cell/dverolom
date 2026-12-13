// Скелет: координати точок взято з аркуша (пікселі оригінальної картинки).
// pivot = точка обертання частини, at = куди ця точка кріпиться на батькові.
window.RIG={
 bones:{
  hips:{img:'hips',pivot:[697,500]},
  torso:{p:'hips',img:'torso',at:[697,488],pivot:[710,446]},
  head:{p:'torso',img:'head',at:[712,240],pivot:[634,228]},
  cloak:{p:'torso',img:'cloak',at:[712,258],pivot:[724,950],s:[1.3,2.05]},
  uarmR:{p:'torso',img:'uarmR',at:[638,280],pivot:[505,306]},
  padR:{p:'uarmR',img:'padR',at:[505,306],pivot:[528,268]},
  farmR:{p:'uarmR',img:'farmR',at:[497,378],pivot:[479,398]},
  handR:{p:'farmR',img:'handR_open',at:[474,486],pivot:[473,508]},
  dagger:{p:'handR',img:'dagger',at:[478,545],pivot:[1125,401],r:-75,hide:true},
  uarmL:{p:'torso',img:'uarmL',at:[786,280],pivot:[882,306]},
  padL:{p:'uarmL',img:'padL',at:[882,306],pivot:[862,270]},
  farmL:{p:'uarmL',img:'farmL',at:[885,378],pivot:[901,400]},
  handL:{p:'farmL',img:'handL_open',at:[903,490],pivot:[893,510]},
  thighR:{p:'hips',img:'thighR',at:[646,552],pivot:[632,572]},
  shinR:{p:'thighR',img:'shinR',at:[620,662],pivot:[602,690]},
  bootR:{p:'shinR',img:'bootR',at:[598,752],pivot:[590,784]},
  thighL:{p:'hips',img:'thighL',at:[750,552],pivot:[757,572]},
  shinL:{p:'thighL',img:'shinL',at:[762,662],pivot:[775,690]},
  bootL:{p:'shinL',img:'bootL',at:[773,752],pivot:[783,784]},
  mouth:{p:'head',img:null,at:[630,177],pivot:[0,0]}
 },
 order:['cloak','uarmL','uarmR','shinR','shinL','bootR','bootL','thighR','thighL','hips','torso','padR','padL','farmL','farmR','handL','dagger','handR','head','mouth'],
 mouths:{ok:null,happy:'m_laugh',fierce:'m_teeth',scared:'m_o',dead:'m_frown',sad:'m_frown',smile:'m_smile',tongue:'m_tongue'}
};
