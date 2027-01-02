export const hiddenStudioAliases = ['Home artwork','Image shapes','Android cards','Android header','Android navigation'];
const displayAliases = {
  'Home artwork': {tab:'sections',section:'home'},
  'Image shapes': {tab:'cards'},
  'Android cards': {tab:'cards'},
  'Android header': {tab:'header'},
  'Android navigation': {tab:'navigation'},
};
export function studioToolDestination(name){
  const focus=displayAliases[name];
  return focus?{section:'Android display',focus:{...focus}}:{section:name,focus:null};
}
export function visibleStudioTools(names){
  return names.filter(name=>!hiddenStudioAliases.includes(name));
}
