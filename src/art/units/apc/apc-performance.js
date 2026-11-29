import {createAPC as create} from './apc.js';
export const createAPC=options=>create({...options,performance:true});
