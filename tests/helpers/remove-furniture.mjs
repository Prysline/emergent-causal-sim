// Delete Furniture from an authoring document together with every storage assignment that points at it.
export function removeFurniture(doc,id){
  delete doc.furniture[id];
  doc.objectStorageAssignments=(doc.objectStorageAssignments||[]).filter(item=>item.target.id!==id);
  const kept=new Set(doc.objectStorageAssignments.map(item=>item.id));
  for(const resident of Object.values(doc.residents)){
    const known=resident.initial.knownObjectStorageAssignmentIds;
    if(known)resident.initial.knownObjectStorageAssignmentIds=known.filter(ref=>kept.has(ref));
  }
}
