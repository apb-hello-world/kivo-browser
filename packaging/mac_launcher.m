#import <Foundation/Foundation.h>
#include <libproc.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <unistd.h>

// The queue is writable only by the installing user.
static BOOL owned(NSString *path) {
    struct stat st;
    return !lstat(path.fileSystemRepresentation, &st) && S_ISDIR(st.st_mode)
        && st.st_uid == getuid() && !(st.st_mode & 0022);
}
static BOOL running(NSString *exe) {
    int bytes = proc_listpids(PROC_ALL_PIDS, 0, NULL, 0) + 4096;
    NSMutableData *list = [NSMutableData dataWithLength:bytes];
    int size = proc_listpids(PROC_ALL_PIDS, 0, list.mutableBytes, bytes);
    if (size <= 0 || size >= bytes) return YES;
    pid_t *pids = list.mutableBytes;
    for (int i=0; i<size/sizeof(pid_t); ++i) {
        char buf[PROC_PIDPATHINFO_MAXSIZE];
        if (pids[i]>0 && proc_pidpath(pids[i],buf,sizeof buf)>0 &&
            !strcmp(buf,exe.fileSystemRepresentation)) return YES;
    }
    return NO;
}
static NSString *build(NSString *app) {
    return [NSString stringWithContentsOfFile:[app stringByAppendingPathComponent:@"Contents/Resources/kivo-build"]
                                    encoding:NSUTF8StringEncoding error:nil];
}
static BOOL matchingChannel(NSString *app, NSString *next, NSString *version) {
    NSString *relative=@"Contents/Resources/update.conf";
    NSString *path=[app stringByAppendingPathComponent:relative];
    // Local development bundles have no update.conf.
    if (![[NSFileManager defaultManager] fileExistsAtPath:path]) return YES;
    NSString *installed=[NSString stringWithContentsOfFile:path encoding:NSASCIIStringEncoding error:nil];
    NSMutableArray *fields=[[installed componentsSeparatedByString:@"|"] mutableCopy];
    if (fields.count!=5 || ![fields[3] isEqual:build(app)]) return NO;
    fields[3]=version;
    NSString *candidate=[NSString stringWithContentsOfFile:[next stringByAppendingPathComponent:relative]
                                                  encoding:NSASCIIStringEncoding error:nil];
    return [candidate isEqual:[fields componentsJoinedByString:@"|"]];
}
static void apply(NSString *app, NSString *exe) {
    NSString *parent=app.stringByDeletingLastPathComponent;
    NSString *queue=[parent stringByAppendingPathComponent:@".KivoUpdates.noindex"];
    NSString *next=[queue stringByAppendingPathComponent:@"Next.app"];
    if (![parent.lastPathComponent isEqual:@"Applications"] || ![app.lastPathComponent isEqual:@"Kivo.app"]
        || !owned(parent) || !owned(app) || !owned(queue) || !owned(next)) return;
    int lock=open(queue.fileSystemRepresentation,O_RDONLY|O_DIRECTORY|O_CLOEXEC);
    if (lock<0 || flock(lock,LOCK_EX)) return;
    NSString *version=build(next);
    if (version.length!=14 || build(app).length!=14 || [version compare:build(app)]!=NSOrderedDescending || running(exe)) return;
    NSTask *verify=[NSTask new];
    verify.launchPath=@"/usr/bin/codesign";
    NSString *requirement=@"-R=identifier \"day.aterrible.kivo.preview\"";
#ifdef KIVO_TEAM
    requirement=[requirement stringByAppendingFormat:@" and anchor apple generic and certificate leaf[subject.OU] = \"%s\" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists", KIVO_TEAM];
#endif
    verify.arguments=@[@"--verify",@"--deep",@"--strict",requirement,next];
    if (![verify launchAndReturnError:nil]) return;
    [verify waitUntilExit];
    if (verify.terminationStatus || !matchingChannel(app,next,version) || running(exe)) return;
    if (renamex_np(app.fileSystemRepresentation,next.fileSystemRepresentation,RENAME_SWAP)) return;
    // execv below starts the swapped runtime. The old app is the rollback copy.
}
int main(int argc,char **argv) {
    @autoreleasepool {
        NSString *app=NSBundle.mainBundle.bundlePath;
        NSString *exe=[app stringByAppendingPathComponent:@"Contents/MacOS/firefox"];
        NSString *ini=[app stringByAppendingPathComponent:@"Contents/Resources/browser/application.ini"];
        if (argc==4 && !strcmp(argv[1],"--restart-update")) {
            pid_t pid=atoi(argv[2]);
            if (pid<=1) return 1;
            for (int i=0; i<900 && !kill(pid,0); ++i) usleep(100000);
            if (!kill(pid,0)) return 1;
            argv[1]="-profile"; argv[2]=argv[3]; argv[3]=NULL;
        }
        apply(app,exe);
        if (setenv("XUL_APP_FILE",ini.fileSystemRepresentation,1)) return 1;
        argv[0]=(char *)exe.fileSystemRepresentation;
        execv(argv[0],argv);
        return 1;
    }
}
