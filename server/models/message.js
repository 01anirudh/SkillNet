import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
    from_user_id:{type:String,ref:'User',required:true},
    to_user_id:{type:String,ref:'User',required:true},
    message_type:{type:String,enum:['text','image']},
    text:{type:String,trim:true,maxlength:4000},
    media_url:{type:String},
    seen:{type:Boolean,default:false}
},{timestamps:true,minimize:false})

messageSchema.index({ to_user_id: 1, _id: -1 });
messageSchema.index({ from_user_id: 1, to_user_id: 1, _id: -1 });

const Message = mongoose.model('message',messageSchema);

export default Message;
