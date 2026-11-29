import {createMLRS as create} from './mlrs.js';
export const createMLRS=options=>create({...options,performance:true});
