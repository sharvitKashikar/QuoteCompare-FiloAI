import { useState, useEffect } from 'react';
import { FileUpload, UploadedFile } from '@/components/FileUpload';
import { ChatInterface } from '@/components/ChatInterface';
import { ChatSidebar } from '@/components/ChatSidebar';
import { Header } from '@/components/Header';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { chatAPI } from '@/lib/api';

const ACTIVE_CHAT_KEY = 'quotecompare_active_chat';

const Index = () => {
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(() => {
    // Initialize from localStorage on mount
    const saved = localStorage.getItem(ACTIVE_CHAT_KEY);
    return saved || null;
  });
  const [refreshChats, setRefreshChats] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Load documents for active chat on mount
  useEffect(() => {
    if (activeChatId) {
      loadChatDocuments(activeChatId);
    }
  }, []); // Only run on mount

  // Persist activeChatId to localStorage whenever it changes
  useEffect(() => {
    if (activeChatId) {
      localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId);
    } else {
      localStorage.removeItem(ACTIVE_CHAT_KEY);
    }
  }, [activeChatId]);

  const loadChatDocuments = async (chatId: string) => {
    try {
      const response = await chatAPI.getChatDocuments(chatId);
      const documents = response.data.documents || [];
      const uploadedDocs: UploadedFile[] = documents.map((doc: any) => ({
        name: doc.fileName,
        size: 0,
        uploadedAt: new Date(doc.createdAt),
        status: 'success' as const,
      }));
      setUploadedFiles(uploadedDocs);
      console.log(`Loaded ${uploadedDocs.length} document(s) for chat ${chatId}`);
    } catch (error) {
      console.error('Failed to load chat documents:', error);
      setUploadedFiles([]);
    }
  };

  const handleFileUploaded = (file: UploadedFile) => {
    setUploadedFiles(prev => [...prev, file]);
  };

  const handleNewChat = async () => {
    // Clear current state
    setActiveChatId(null);
    setUploadedFiles([]);

    // Create a new chat in the database with an initial system message
    try {
      const response = await chatAPI.sendMessage({
        message: 'New chat started',
        chatId: undefined
      });
      const newChatId = response.data.chatId;
      console.log(`Created new chat: ${newChatId}`);

      // Set as active chat
      setActiveChatId(newChatId);
      setRefreshChats(prev => prev + 1);
    } catch (error) {
      console.error('Failed to create new chat:', error);
    }
  };

  const handleChatCreated = (chatId: string) => {
    setActiveChatId(chatId);
    setRefreshChats(prev => prev + 1);
  };

  const handleSelectChat = async (chatId: string) => {
    setActiveChatId(chatId);
    setSidebarOpen(false);
    await loadChatDocuments(chatId);
  };

  const handleDeleteChat = (chatId: string) => {
    if (activeChatId === chatId) {
      setActiveChatId(null);
    }
  };

  return (
    <div className="h-screen bg-gradient-to-br from-background via-background to-muted/20 flex flex-col overflow-hidden">
      <Header onNewChat={handleNewChat} onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} />

      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-80 flex-shrink-0">
          <ChatSidebar
            activeChatId={activeChatId}
            onSelectChat={handleSelectChat}
            onDeleteChat={handleDeleteChat}
            refreshTrigger={refreshChats}
          />
        </aside>

        {/* Mobile Sidebar */}
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="p-0 w-80">
            <ChatSidebar
              activeChatId={activeChatId}
              onSelectChat={handleSelectChat}
              onDeleteChat={handleDeleteChat}
              refreshTrigger={refreshChats}
            />
          </SheetContent>
        </Sheet>

        {/* Main Content */}
        <main className="flex-1 overflow-auto">
          <div className="container mx-auto px-4 py-6 max-w-4xl">
            <div className="space-y-6">
              <div className="min-h-[400px]">
                <FileUpload
                  onFileUploaded={handleFileUploaded}
                  uploadedFiles={uploadedFiles}
                  activeChatId={activeChatId}
                  onChatCreated={handleChatCreated}
                />
              </div>

              <div className="min-h-[500px]">
                <ChatInterface
                  hasUploadedFiles={uploadedFiles.length > 0}
                  activeChatId={activeChatId}
                  onChatCreated={handleChatCreated}
                />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default Index;
