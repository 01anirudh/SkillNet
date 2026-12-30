import {createAsyncThunk, createSlice} from '@reduxjs/toolkit'
import api from '../../api/axios'

const initialState = { messages: [], next: null, loading: false, request: null }

export const fetchMessages = createAsyncThunk('messages/fetchMessages',
    async ({token,userId,before}) => {
        const {data} = await api.post('/api/message/get', { to_user_id:userId, before }, {
            headers:{ Authorization:'Bearer ' + token }
        })
        return data
    }
)

const messagesSlice = createSlice({
    name:'messages',
    initialState,
    reducers:{
        setMessages:(state,action)=>{ state.messages = action.payload },
        addMessage:(state,action)=>{
            if (!state.messages.some(m => m._id === action.payload._id)) state.messages.push(action.payload)
        },
        resetMessages:()=>initialState,
    },
    extraReducers: builder => {
        builder.addCase(fetchMessages.pending, (state,action) => {
            state.loading = true
            state.request = action.meta.requestId
        }).addCase(fetchMessages.fulfilled,(state,action)=>{
            if (state.request !== action.meta.requestId) return
            state.loading = false
            const seen = new Set(state.messages.map(m => m._id))
            for (const message of action.payload.messages) {
                if (!seen.has(message._id)) state.messages.push(message)
            }
            state.next = action.payload.next
        }).addCase(fetchMessages.rejected,(state,action)=>{
            if (state.request === action.meta.requestId) state.loading = false
        })
    }
})

export const {setMessages,addMessage,resetMessages} = messagesSlice.actions
export default messagesSlice.reducer
