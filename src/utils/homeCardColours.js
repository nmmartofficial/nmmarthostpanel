export function updateHomeCardColour(appearance,area,id,field,value){
  if(!['categories','brands','subcategories'].includes(area)||!/^\d{1,15}$/.test(String(id))||
    !['color','text'].includes(field)||(value!==undefined&&!/^#[0-9a-f]{6}$/i.test(value)))return appearance;
  const a=appearance||{version:1}, cards={...a.items?.[area]}, key=String(id);
  if(!cards[key]&&Object.keys(cards).length>=40)return a;
  const card={...cards[key]};
  if(value===undefined)delete card[field];else card[field]=value;
  if(Object.keys(card).length)cards[key]=card;else delete cards[key];
  return {...a,version:1,items:{...a.items,[area]:cards}};
}
