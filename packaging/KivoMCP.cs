// A byte transport only. Browser chrome owns the MCP protocol and all grants.
// One host per connection. Session tags keep delayed replies off a later pipe.
using System;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;

class KivoMCP {
    static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    static string token, name;
    static volatile StreamWriter current;
    static volatile string session;
    static string Read(TextReader input) {
        var line = new StringBuilder();
        for (;;) {
            int c = input.Read();
            if (c < 0) return null;
            if (c == 10) return line.ToString().TrimEnd('\r');
            if (line.Length >= 2097152) throw new InvalidDataException();
            line.Append((char)c);
        }
    }
    static StreamWriter Writer(Stream s) {
        return new StreamWriter(s, Utf8) { AutoFlush = true, NewLine = "\n" };
    }
    static string Nonce() {
        var bytes = new byte[32];
        using(var rng=RandomNumberGenerator.Create()) rng.GetBytes(bytes);
        return Convert.ToBase64String(bytes);
    }
    static string Proof(string data) {
        using(var h=new HMACSHA256(Utf8.GetBytes(token)))
            return Convert.ToBase64String(h.ComputeHash(Utf8.GetBytes(data)));
    }
    static bool Match(string a, string b) {
        if (a == null || a.Length != b.Length) return false;
        int diff = 0;
        for (int i=0; i<a.Length; i++) diff |= a[i]^b[i];
        return diff==0;
    }
    static void Replies() {
        try {
            string s;
            while ((s=Read(Console.In))!=null) {
                var output=current;
                if (output!=null && s.StartsWith(session+"\t",StringComparison.Ordinal)) {
                    try { output.WriteLine(s.Substring(s.IndexOf('\t')+1)); }
                    catch (IOException) {} catch (ObjectDisposedException) {}
                }
            }
        } finally { Environment.Exit(0); }
    }
    static void Host() {
        var acl=new PipeSecurity();
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),
            PipeAccessRights.FullControl,AccessControlType.Deny));
        acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,
            PipeAccessRights.FullControl,AccessControlType.Allow));
        new Thread(Replies){IsBackground=true}.Start();
        bool launched=false;
        for (;;) {
            using(var pipe=new NamedPipeServerStream(name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous,65536,65536,acl)) {
                if(!launched) { Console.WriteLine("READY"); launched=true; }
                pipe.WaitForConnection();
                try {
                    var input=new StreamReader(pipe,Utf8,false);
                    var output=Writer(pipe);
                    var challenge=Nonce();
                    using(var timeout=new Timer(delegate { try { pipe.Disconnect(); } catch {} },null,5000,Timeout.Infinite)) {
                        output.WriteLine(challenge);
                        var nonce=Read(input);
                        if(nonce==null || nonce.Length!=44 || !Match(Read(input),Proof("client:"+challenge+nonce))) continue;
                        output.WriteLine(Proof("host:"+challenge+nonce));
                    }
                    session=Guid.NewGuid().ToString("N");
                    current=output;
                    Console.WriteLine("BEGIN "+session);
                    string line;
                    while ((line=Read(input))!=null) Console.WriteLine(session+"\t"+line);
                } catch(IOException) {} catch(InvalidDataException) {} catch(ArgumentException) {} catch(InvalidOperationException) {}
                finally {
                    if(current!=null) Console.WriteLine("END "+session);
                    current=null;
                    if(pipe.IsConnected) pipe.Disconnect();
                }
            }
        }
    }
    static void Client() {
        using(var pipe=new NamedPipeClientStream(".",name,PipeDirection.InOut,PipeOptions.Asynchronous,TokenImpersonationLevel.Identification)) {
            pipe.Connect(5000);
            var input=new StreamReader(pipe,Utf8,false);
            var output=Writer(pipe);
            var nonce=Nonce();
            var challenge=Read(input);
            if(challenge==null || challenge.Length!=44) throw new IOException();
            output.WriteLine(nonce);
            output.WriteLine(Proof("client:"+challenge+nonce));
            if(!Match(Read(input),Proof("host:"+challenge+nonce))) throw new IOException();
            new Thread(delegate() {
                try {
                    string s;
                    while((s=Read(input))!=null) Console.WriteLine(s);
                } catch {} finally { Environment.Exit(0); }
            }) {IsBackground=true}.Start();
            string line;
            while((line=Read(Console.In))!=null) output.WriteLine(line);
        }
    }
    static int Main(string[] args) {
        try {
            Console.InputEncoding=Console.OutputEncoding=Utf8;
            bool host=args.Length==1 && args[0]=="--host";
            token=host?Read(Console.In):Environment.GetEnvironmentVariable("KIVO_MCP_TOKEN");
            if(token==null || token.Length!=64 || !System.Text.RegularExpressions.Regex.IsMatch(token,"^[0-9a-f]{64}$"))
                throw new ArgumentException();
            name="Kivo.MCP."+token.Substring(0,16);
            if(host) Host(); else Client();
            return 0;
        } catch {
            Console.Error.WriteLine("Kivo MCP unavailable. Check KIVO_MCP_TOKEN, the running profile and connection status.");
            return 1;
        }
    }
}
